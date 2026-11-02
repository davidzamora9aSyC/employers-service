import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InviteStatus, EmployerMemberStatus } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuthClientService } from './auth-client.service';
import { RabbitmqService } from '../rabbitmq/rabbitmq.service';
import { CommunicationClientService } from './communication-client.service';
import { CreateEmployerInviteDto } from './dto/create-employer-invite.dto';
import { AcceptEmployerInviteDto } from './dto/accept-employer-invite.dto';
import {
  buildEmployerMemberInviteUrl,
  buildWelcomeTemplateMediaPublicUrl,
} from './employer-invite-url.util';

const DEFAULT_INVITE_TTL_MINUTES = 60 * 24 * 7;
const INVITE_PRODUCT_ROLES = new Set(['EMPLOYER_ADMIN']);
const DEFAULT_WHATSAPP_TEMPLATE_CODE = 'employer_admin_invite';
const DEFAULT_EMAIL_TEMPLATE_KEY = 'EMPLOYER_ADMIN_INVITE_EMAIL';

@Injectable()
export class EmployerInvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authClient: AuthClientService,
    private readonly rabbitmq: RabbitmqService,
    private readonly communication: CommunicationClientService,
  ) {}

  async createInvite(params: {
    employerId: string;
    inviterAccountId: string;
    dto: CreateEmployerInviteDto;
  }) {
    const employerId = params.employerId.trim();
    const inviterAccountId = params.inviterAccountId.trim();
    if (!employerId || !inviterAccountId) {
      throw new BadRequestException('Contexto de empresa invalido');
    }

    await this.assertEmployerAdmin(inviterAccountId, employerId);

    const normalizedEmail = params.dto.email.trim().toLowerCase();
    const recipientName = params.dto.recipientName?.trim() || null;
    const productRole = 'EMPLOYER_ADMIN';
    const inviterDisplayName = await this.resolveInviterDisplayName(employerId, inviterAccountId);

    const pending = await this.prisma.employerInvite.findFirst({
      where: {
        employerId,
        email: normalizedEmail,
        status: InviteStatus.PENDING,
        expiresAt: { gt: new Date() },
      },
    });
    if (pending) {
      throw new BadRequestException('Ya existe una invitacion pendiente para este correo');
    }

    const token = randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(token);
    const expiresAt = new Date(
      Date.now() +
        (params.dto.expiresInMinutes ?? DEFAULT_INVITE_TTL_MINUTES) * 60 * 1000,
    );

    const invite = await this.prisma.employerInvite.create({
      data: {
        employerId,
        email: normalizedEmail,
        recipientName,
        inviterDisplayName,
        phoneE164: params.dto.phoneE164?.trim() || null,
        productRole,
        tokenPlain: token,
        tokenHash,
        expiresAt,
        inviterAccountId,
      },
    });

    try {
      const formatted = this.formatInvite(invite, token);
      await this.sendInviteOrThrow({
        employerId,
        email: normalizedEmail,
        recipientName: recipientName ?? undefined,
        phoneE164: params.dto.phoneE164?.trim(),
        productRole,
        token,
        channel: 'email',
      });
      await this.markInviteSent(invite.id, 'email');
      return formatted;
    } catch (error) {
      await this.prisma.employerInvite.delete({ where: { id: invite.id } }).catch(() => null);
      throw error;
    }
  }

  async listInvites(employerId: string, authUserId: string) {
    await this.assertEmployerAdmin(authUserId, employerId);
    const invites = await this.prisma.employerInvite.findMany({
      where: { employerId },
      orderBy: { createdAt: 'desc' },
    });
    return invites.map((invite) => this.formatInvite(invite));
  }

  async revokeInvite(employerId: string, inviteId: string, authUserId: string) {
    await this.assertEmployerAdmin(authUserId, employerId);
    const invite = await this.prisma.employerInvite.findFirst({
      where: { id: inviteId, employerId },
    });
    if (!invite) {
      throw new NotFoundException('Invitacion no encontrada');
    }
    if (invite.status !== InviteStatus.PENDING) {
      throw new BadRequestException('La invitacion ya no esta pendiente');
    }
    const updated = await this.prisma.employerInvite.update({
      where: { id: invite.id },
      data: { status: InviteStatus.REVOKED },
    });
    return this.formatInvite(updated);
  }

  async getInviteByToken(token: string) {
    const invite = await this.findInviteByToken(token);
    if (invite.status !== InviteStatus.PENDING) {
      throw new BadRequestException('La invitacion no esta disponible');
    }
    if (invite.expiresAt < new Date()) {
      await this.prisma.employerInvite.update({
        where: { id: invite.id },
        data: { status: InviteStatus.EXPIRED },
      });
      throw new BadRequestException('La invitacion ha expirado');
    }
    const employer = await this.prisma.employer.findUnique({
      where: { id: invite.employerId },
      select: { displayName: true },
    });
    const inviterDisplayName =
      invite.inviterDisplayName?.trim() ||
      (await this.resolveInviterDisplayName(invite.employerId, invite.inviterAccountId));
    return {
      ...this.formatInvite(invite),
      employerDisplayName: employer?.displayName,
      inviterDisplayName: inviterDisplayName || null,
      inviteMediaUrl: buildWelcomeTemplateMediaPublicUrl('EMPLOYER_ADMIN_INVITE'),
    };
  }

  async acceptInvite(token: string, dto: AcceptEmployerInviteDto) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const invite = await this.resolveInviteForAccept(token, normalizedEmail);

    const founder = await this.prisma.employer.findUnique({
      where: { id: invite.employerId },
      select: { authUserId: true },
    });

    const { authUserId } = await this.authClient.verifyOrCreateEmployerMember({
      email: normalizedEmail,
      password: dto.password,
      firstName: dto.firstName.trim(),
      lastName: dto.lastName.trim(),
      phoneNumber: dto.phoneNumber?.trim(),
      employerId: invite.employerId,
      productRole: invite.productRole,
    });

    if (founder?.authUserId === authUserId) {
      throw new ConflictException('El fundador no puede aceptar una invitacion de su propia empresa');
    }

    const otherMembership = await this.prisma.employerMember.findUnique({
      where: { authUserId },
    });
    if (otherMembership && otherMembership.employerId !== invite.employerId) {
      throw new ConflictException('Esta cuenta ya pertenece a otra empresa');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.employerMember.upsert({
        where: { authUserId },
        update: {
          employerId: invite.employerId,
          productRole: invite.productRole,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          status: EmployerMemberStatus.ACTIVE,
        },
        create: {
          employerId: invite.employerId,
          authUserId,
          productRole: invite.productRole,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          status: EmployerMemberStatus.ACTIVE,
        },
      });
      await tx.employerInvite.update({
        where: { id: invite.id },
        data: { status: InviteStatus.ACCEPTED },
      });
    });

    await this.authClient.grantEmployerAccess({
      accountId: authUserId,
      employerId: invite.employerId,
      productRole: invite.productRole,
    });

    await this.rabbitmq.publishEmployerEvent({
      type: 'EmployerMemberActivated',
      routingKey: 'employers.member.activated',
      data: {
        authUserId,
        employerId: invite.employerId,
        productRole: invite.productRole,
      },
    });

    return {
      ok: true,
      authUserId,
      employerId: invite.employerId,
      productRole: invite.productRole,
    };
  }

  async getInvitePreviewByToken(token: string) {
    return this.getInviteByToken(token);
  }

  async acceptInviteByToken(dto: AcceptEmployerInviteDto & { token: string }) {
    return this.acceptInvite(dto.token, dto);
  }

  async resendInvite(params: {
    employerId: string;
    inviteId: string;
    authUserId: string;
    channel: 'email' | 'whatsapp';
    token?: string;
    overridePhoneE164?: string;
  }) {
    await this.assertEmployerAdmin(params.authUserId, params.employerId);
    const invite = await this.prisma.employerInvite.findFirst({
      where: { id: params.inviteId, employerId: params.employerId },
    });
    if (!invite) throw new NotFoundException('Invitación no encontrada');
    if (invite.status !== InviteStatus.PENDING) {
      throw new BadRequestException('La invitación ya no está pendiente');
    }
    if (invite.expiresAt < new Date()) {
      await this.prisma.employerInvite.update({
        where: { id: invite.id },
        data: { status: InviteStatus.EXPIRED },
      });
      throw new BadRequestException('La invitación ha expirado');
    }

    const token = this.resolveReusableToken(params.token, invite.tokenPlain);
    const tokenHash = this.hashToken(token);
      await this.prisma.employerInvite.update({
        where: { id: invite.id },
        data: {
          tokenPlain: token,
          tokenHash,
          recipientName: invite.recipientName,
          inviterDisplayName: invite.inviterDisplayName,
          phoneE164: params.overridePhoneE164?.trim() || invite.phoneE164,
        },
      });

    await this.sendInviteOrThrow({
      employerId: params.employerId,
      email: invite.email,
      recipientName: invite.recipientName ?? undefined,
      phoneE164: (params.overridePhoneE164?.trim() || invite.phoneE164 || undefined) ?? undefined,
      productRole: invite.productRole,
      token,
      channel: params.channel,
    });

    await this.markInviteSent(invite.id, params.channel);

    return { ok: true, token };
  }

  private resolveReusableToken(token?: string | null, existingToken?: string | null) {
    const normalized = token?.trim();
    if (normalized) return normalized;
    const normalizedExisting = existingToken?.trim();
    if (normalizedExisting) return normalizedExisting;
    return randomBytes(32).toString('hex');
  }

  private async markInviteSent(inviteId: string, channel: string) {
    const now = new Date();
    await this.prisma.employerInvite.update({
      where: { id: inviteId },
      data: {
        lastSentAt: now,
        lastSentChannel: channel,
        sentViaEmailAt: channel === 'email' ? now : undefined,
        sentViaWhatsappAt: channel === 'whatsapp' ? now : undefined,
        sentCount: { increment: 1 },
      },
    });
  }

  private buildInviteUrl(token: string) {
    return buildEmployerMemberInviteUrl(token);
  }

  private async sendInviteOrThrow(params: {
    employerId: string;
    email: string;
    recipientName?: string;
    phoneE164?: string;
    productRole: string;
    token: string;
    channel?: 'email' | 'whatsapp';
  }) {
    const employer = await this.prisma.employer.findUnique({
      where: { id: params.employerId },
      select: { displayName: true },
    });
    const employerName = employer?.displayName?.trim() || 'tu empresa';
    const inviteUrl = this.buildInviteUrl(params.token);
    const roleLabel =
      params.productRole === 'EMPLOYER_ADMIN'
        ? 'Administrador'
        : params.productRole === 'EMPLOYER_BILLING'
          ? 'Facturación'
          : params.productRole;

    const recipientName = params.recipientName?.trim() || this.deriveRecipientName(params.email);
    const emailText = this.buildEmployerAdminInviteText({ recipientName, employerName, inviteUrl });
    const emailHtml = this.buildEmployerAdminInviteHtml({ recipientName, employerName, inviteUrl });

    const sendEmail = params.channel ? params.channel === 'email' : true;
    const sendWhatsapp = params.channel ? params.channel === 'whatsapp' : false;

    if (sendEmail) {
      await this.communication.sendEmail({
        to: params.email,
        subject: `${employerName} te invitó a administrar en MeuDoc`,
        text: emailText,
        html: emailHtml,
        templateKey: DEFAULT_EMAIL_TEMPLATE_KEY,
        metadata: {
          employerId: params.employerId,
          productRole: params.productRole,
        },
      });
    }

    if (sendWhatsapp) {
      const phone = params.phoneE164?.trim();
      if (!phone) {
        throw new BadRequestException('Teléfono requerido para WhatsApp');
      }

      const metaTemplateName = process.env.EMPLOYER_ADMIN_INVITE_WA_TEMPLATE_NAME?.trim();
      if (!metaTemplateName) {
        throw new ServiceUnavailableException('Plantilla de WhatsApp no configurada');
      }
      const metaLanguageCode = process.env.EMPLOYER_ADMIN_INVITE_WA_LANGUAGE_CODE?.trim() || 'es_CO';
      const buttonIndex = process.env.EMPLOYER_ADMIN_INVITE_WA_BUTTON_URL_PARAM_INDEX?.trim() || '0';

      const bodyParamKeys =
        (process.env.EMPLOYER_ADMIN_INVITE_WA_BODY_PARAM_KEYS ?? 'recipientName,employerName,employerName')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean);
      const bodyParams = bodyParamKeys.map((key) => {
        if (key === 'recipientName') return recipientName;
        if (key === 'employerName') return employerName;
        if (key === 'roleLabel') return roleLabel;
        if (key === 'inviteUrl') return inviteUrl;
        if (key === 'email') return params.email;
        return '';
      });

      // For CTA dynamic URL templates, pass the token as the URL param by default.
      await this.communication.sendWhatsappTemplate({
        toE164: phone,
        templateCode: DEFAULT_WHATSAPP_TEMPLATE_CODE,
        metaTemplateName,
        metaLanguageCode,
        metaBodyParams: bodyParams,
        metaHeaderMediaKey: 'EMPLOYER_ADMIN_INVITE',
        metaButtonUrlParam: params.token,
        metaButtonUrlParamIndex: buttonIndex,
        idempotencyKey: `employer-invite:${params.employerId}:${params.email}:${params.productRole}:${params.token}`,
      });
    }
  }

  private async resolveInviteForAccept(token: string, normalizedEmail: string) {
    const invite = await this.findInviteByToken(token);
    if (invite.status !== InviteStatus.PENDING) {
      if (invite.status === InviteStatus.ACCEPTED) {
        throw new BadRequestException('Invitacion ya fue aceptada');
      }
      if (invite.status === InviteStatus.REVOKED) {
        throw new BadRequestException('Invitacion revocada');
      }
      throw new BadRequestException('Invitacion invalida');
    }
    if (invite.expiresAt < new Date()) {
      await this.prisma.employerInvite.update({
        where: { id: invite.id },
        data: { status: InviteStatus.EXPIRED },
      });
      throw new BadRequestException('Invitacion expirada');
    }
    if (invite.email !== normalizedEmail) {
      throw new BadRequestException('El email no coincide con la invitacion');
    }

    const employer = await this.prisma.employer.findUnique({
      where: { id: invite.employerId },
      select: { email: true },
    });
    if (employer?.email === normalizedEmail) {
      throw new ConflictException('Este correo ya pertenece a la empresa');
    }

    return invite;
  }

  async assertEmployerAdmin(authUserId: string, employerId: string) {
    const employer = await this.prisma.employer.findUnique({
      where: { id: employerId },
    });
    if (!employer) {
      throw new ForbiddenException('No tienes permisos para invitar en esta empresa');
    }
    if (employer.authUserId === authUserId) {
      return;
    }
    const membership = await this.prisma.employerMember.findFirst({
      where: {
        employerId,
        authUserId,
        productRole: 'EMPLOYER_ADMIN',
        status: EmployerMemberStatus.ACTIVE,
      },
    });
    if (!membership) {
      throw new ForbiddenException('No tienes permisos para invitar en esta empresa');
    }
  }

  private async findInviteByToken(token: string) {
    const tokenHash = this.hashToken(token.trim());
    const invite = await this.prisma.employerInvite.findUnique({
      where: { tokenHash },
    });
    if (!invite) {
      throw new NotFoundException('Invitacion no encontrada');
    }
    return invite;
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private deriveRecipientName(email: string) {
    const normalized = email.trim().toLowerCase();
    const local = normalized.split('@')[0] ?? '';
    const cleaned = local.replace(/[._-]+/g, ' ').replace(/\d+/g, ' ').trim();
    if (!cleaned) return 'Hola';
    const first = cleaned.split(/\s+/)[0] ?? cleaned;
    return first ? first.charAt(0).toUpperCase() + first.slice(1) : 'Hola';
  }

  private async resolveInviterDisplayName(employerId: string, authUserId: string) {
    const membership = await this.prisma.employerMember.findFirst({
      where: {
        employerId,
        authUserId,
      },
      select: {
        firstName: true,
        lastName: true,
      },
    });

    const fullName = [membership?.firstName, membership?.lastName]
      .map((value) => value?.trim() || '')
      .filter(Boolean)
      .join(' ')
      .trim();

    return fullName || null;
  }

  private buildEmployerAdminInviteText(input: { recipientName: string; employerName: string; inviteUrl: string }) {
    return (
      `Hola ${input.recipientName},\n\n` +
      `${input.employerName} te ha invitado a administrar los planes de salud y bienestar de los colaboradores de ${input.employerName} a través de MeuDoc.\n\n` +
      `Desde la plataforma podrás gestionar suscripciones, seguimiento de beneficios y acceso a servicios de salud para la empresa.\n\n` +
      `Para activar tu acceso, ingresa aquí:\n${input.inviteUrl}\n`
    );
  }

  private buildEmployerAdminInviteHtml(input: { recipientName: string; employerName: string; inviteUrl: string }) {
    const safeName = this.escapeHtml(input.recipientName);
    const safeEmployer = this.escapeHtml(input.employerName);
    const safeUrl = this.escapeHtml(input.inviteUrl);

    return `
      <div style="font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,Arial; line-height:1.55; color:#0f172a;">
        <p style="margin:0 0 12px;">Hola <strong>${safeName}</strong>,</p>
        <p style="margin:0 0 14px;">
          <strong>${safeEmployer}</strong> te ha invitado a administrar los planes de salud y bienestar de los colaboradores de
          <strong> ${safeEmployer}</strong> a través de MeuDoc.
        </p>
        <p style="margin:0 0 14px;">
          Desde la plataforma podrás gestionar suscripciones, seguimiento de beneficios y acceso a servicios de salud para la empresa.
        </p>
        <p style="margin:0 0 14px;">Para activar tu acceso, ingresa aquí:</p>
        <p style="margin:0 0 18px;">
          <a href="${safeUrl}" style="display:inline-block; background:#0f172a; color:#ffffff; text-decoration:none; font-weight:700; padding:12px 16px; border-radius:12px;">
            Administrar en MeuDoc
          </a>
        </p>
        <p style="margin:0; font-size:12px; color:#64748b;">
          Si el botón no funciona, copia y pega este enlace: ${safeUrl}
        </p>
      </div>
    `.trim();
  }

  private escapeHtml(value: string) {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private formatInvite(
    invite: {
      id: string;
      employerId: string;
      email: string;
      phoneE164?: string | null;
      inviterDisplayName?: string | null;
      productRole: string;
      status: InviteStatus;
      expiresAt: Date;
      createdAt: Date;
      recipientName?: string | null;
      lastSentAt?: Date | null;
      lastSentChannel?: string | null;
      sentViaEmailAt?: Date | null;
      sentViaWhatsappAt?: Date | null;
      sentCount?: number | null;
      tokenPlain?: string | null;
    },
    token?: string,
  ) {
    return {
      id: invite.id,
      employerId: invite.employerId,
      email: invite.email,
      recipientName: invite.recipientName ?? null,
      phoneE164: invite.phoneE164 ?? null,
      inviterDisplayName: invite.inviterDisplayName ?? null,
      productRole: invite.productRole,
      status: invite.status,
      expiresAt: invite.expiresAt.toISOString(),
      createdAt: invite.createdAt.toISOString(),
      lastSentAt: invite.lastSentAt ? invite.lastSentAt.toISOString() : null,
      lastSentChannel: invite.lastSentChannel ?? null,
      sentViaEmailAt: invite.sentViaEmailAt ? invite.sentViaEmailAt.toISOString() : null,
      sentViaWhatsappAt: invite.sentViaWhatsappAt ? invite.sentViaWhatsappAt.toISOString() : null,
      sentCount: invite.sentCount ?? 0,
      ...(token ? { token } : {}),
    };
  }
}
