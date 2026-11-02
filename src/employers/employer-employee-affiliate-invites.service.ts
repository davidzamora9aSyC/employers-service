import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InviteStatus, EmployerMemberStatus, Prisma } from '@prisma/client';
import { normalizeEmployerDocumentId, requireEmployerDocumentId } from './employer-document-id.util';
import { EmployerEmployeeAffiliateMembersService } from './employer-employee-affiliate-members.service';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RabbitmqService } from '../rabbitmq/rabbitmq.service';
import { AuthClientService } from './auth-client.service';
import { CreateEmployerEmployeeAffiliateInviteDto } from './dto/create-employer-employee-affiliate-invite.dto';
import { AcceptEmployerEmployeeAffiliateInviteDto } from './dto/accept-employer-employee-affiliate-invite.dto';
import {
  buildEmployeeAffiliateInviteUrl,
  buildWelcomeTemplateMediaPublicUrl,
} from './employer-invite-url.util';

const DEFAULT_INVITE_TTL_MINUTES = 60 * 24 * 14;
const DEFAULT_TEMPLATE_CODE = 'employer_employee_affiliate_invite';

@Injectable()
export class EmployerEmployeeAffiliateInvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rabbitmq: RabbitmqService,
    private readonly authClient: AuthClientService,
    private readonly affiliateMembers: EmployerEmployeeAffiliateMembersService,
  ) {}

  async createInvite(params: {
    employerId: string;
    inviterAccountId: string;
    dto: CreateEmployerEmployeeAffiliateInviteDto;
  }) {
    const employerId = params.employerId.trim();
    const inviterAccountId = params.inviterAccountId.trim();
    if (!employerId || !inviterAccountId) {
      throw new BadRequestException('Contexto de empresa inválido');
    }

    await this.assertEmployerAdmin(inviterAccountId, employerId);

    const firstName = params.dto.firstName.trim();
    const lastName = params.dto.lastName.trim();
    const email = params.dto.email?.trim().toLowerCase() || null;
    const phoneE164 = this.normalizeInvitePhone(params.dto.phoneE164);
    const documentId = requireEmployerDocumentId(params.dto.documentId);
    const inviterDisplayName = await this.resolveInviterDisplayName(employerId, inviterAccountId);

    if (!firstName || !lastName) {
      throw new BadRequestException('Nombre y apellido requeridos');
    }
    if (!email && !phoneE164) {
      throw new BadRequestException('Email o teléfono requerido');
    }

    await this.affiliateMembers.assertDocumentAvailableForEmployer({ employerId, documentId });

    const token = randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(token);
    const expiresAt = new Date(Date.now() + DEFAULT_INVITE_TTL_MINUTES * 60 * 1000);

    const invite = await this.prisma.$transaction(async (tx) => {
      await this.revokeSupersededPendingInvites(tx, employerId, email, phoneE164, documentId);

      return tx.employerEmployeeAffiliateInvite.create({
        data: {
          employerId,
          firstName,
          lastName,
          documentId,
          email,
          phoneE164,
          inviterDisplayName,
          tokenPlain: token,
          tokenHash,
          expiresAt,
          inviterAccountId,
        },
      });
    });

    return this.formatInvite(invite, token);
  }

  async listInvites(employerId: string, authUserId: string) {
    await this.assertEmployerAdmin(authUserId, employerId);
    const invites = await this.prisma.employerEmployeeAffiliateInvite.findMany({
      where: { employerId },
      orderBy: { createdAt: 'desc' },
    });
    return invites.map((invite) => this.formatInvite(invite));
  }

  async getInvitePreviewByToken(token: string) {
    const invite = await this.findInviteByToken(token);
    if (invite.status !== InviteStatus.PENDING) {
      throw new BadRequestException('La invitación no está disponible');
    }
    if (invite.expiresAt < new Date()) {
      await this.prisma.employerEmployeeAffiliateInvite.update({
        where: { id: invite.id },
        data: { status: InviteStatus.EXPIRED },
      });
      throw new BadRequestException('La invitación ha expirado');
    }

    const employer = await this.prisma.employer.findUnique({
      where: { id: invite.employerId },
      select: { displayName: true },
    });

    let existingAccount = false;
    const inviteEmail = invite.email?.trim().toLowerCase();
    if (inviteEmail) {
      try {
        const check = await this.authClient.accountExistsByEmail(inviteEmail);
        existingAccount = Boolean(check.exists);
      } catch {
        existingAccount = false;
      }
    }

    const inviterDisplayName =
      invite.inviterDisplayName?.trim() ||
      (await this.resolveInviterDisplayName(invite.employerId, invite.inviterAccountId));

    return {
      invite: this.formatInvite(invite),
      employerDisplayName: employer?.displayName ?? null,
      existingAccount,
      inviterDisplayName: inviterDisplayName || null,
      inviteMediaUrl: buildWelcomeTemplateMediaPublicUrl('EMPLOYER_EMPLOYEE_AFFILIATE_INVITE'),
    };
  }

  async acceptInviteByToken(token: string, dto: AcceptEmployerEmployeeAffiliateInviteDto) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const invite = await this.resolveInviteForAccept(token, normalizedEmail, dto.phoneNumber?.trim());

    const phoneForAuth = invite.phoneE164?.trim() || undefined;

    const { exists: accountExists } = await this.authClient.accountExistsByEmail(normalizedEmail);

    const linkParams = {
      email: normalizedEmail,
      firstName: invite.firstName.trim(),
      lastName: invite.lastName.trim(),
      phoneNumber: phoneForAuth,
    };

    const { authUserId, patientId } = accountExists
      ? await this.authClient.linkPatientForAffiliateInvite(linkParams)
      : await (async () => {
          const password = dto.password?.trim() ?? '';
          if (password.length < 8) {
            throw new BadRequestException(
              'Define una contraseña de al menos 8 caracteres para crear tu cuenta.',
            );
          }
          return this.authClient.verifyOrCreatePatient({
            ...linkParams,
            password,
          });
        })();

    const memberDocumentId = requireEmployerDocumentId(invite.documentId);
    await this.affiliateMembers.assertDocumentAvailableForEmployer({
      employerId: invite.employerId,
      documentId: memberDocumentId,
      excludeAuthUserId: authUserId,
    });

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.employerEmployeeAffiliateMember.upsert({
          where: { authUserId },
          update: {
            employerId: invite.employerId,
            patientId,
            firstName: invite.firstName,
            lastName: invite.lastName,
            documentId: memberDocumentId,
            email: normalizedEmail,
            phoneE164: invite.phoneE164 ?? null,
            status: 'ACTIVE',
            joinedAt: new Date(),
          },
          create: {
            employerId: invite.employerId,
            authUserId,
            patientId,
            firstName: invite.firstName,
            lastName: invite.lastName,
            documentId: memberDocumentId,
            email: normalizedEmail,
            phoneE164: invite.phoneE164 ?? null,
            status: 'ACTIVE',
            joinedAt: new Date(),
          },
        });

        await tx.employerEmployeeAffiliateInvite.update({
          where: { id: invite.id },
          data: { status: InviteStatus.ACCEPTED },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Ya hay un empleado afiliado con esta cédula en la empresa.');
      }
      throw error;
    }

    await this.rabbitmq.publishEmployerEvent({
      type: 'EmployerEmployeeAffiliateMemberActivated',
      routingKey: 'employers.employee_affiliate_member.activated',
      data: {
        employerId: invite.employerId,
        authUserId,
        patientId,
      },
    });

    return { ok: true, employerId: invite.employerId, authUserId, patientId };
  }

  async revokeInvite(employerId: string, inviteId: string, authUserId: string) {
    await this.assertEmployerAdmin(authUserId, employerId);

    const invite = await this.prisma.employerEmployeeAffiliateInvite.findFirst({
      where: { id: inviteId, employerId },
    });
    if (!invite) {
      throw new NotFoundException('Invitación no encontrada');
    }
    if (invite.status === InviteStatus.ACCEPTED) {
      throw new BadRequestException('No se puede revocar una invitación ya aceptada');
    }

    await this.prisma.employerEmployeeAffiliateInvite.delete({
      where: { id: invite.id },
    });

    return { ok: true, id: invite.id };
  }

  async issueInviteLink(params: { employerId: string; inviteId: string; authUserId: string }) {
    await this.assertEmployerAdmin(params.authUserId, params.employerId);
    await this.getPendingInviteOrThrow(params.employerId, params.inviteId);
    const token = await this.refreshInviteTokenForPendingInvite(params.inviteId);
    return { ok: true, token, inviteUrl: buildEmployeeAffiliateInviteUrl(token) };
  }

  async sendInvite(params: {
    employerId: string;
    inviteId: string;
    authUserId: string;
    channel?: 'email' | 'whatsapp';
    token?: string;
    overrideEmail?: string;
    overridePhoneE164?: string;
    linkOnly?: boolean;
  }) {
    if (params.linkOnly) {
      return this.issueInviteLink({
        employerId: params.employerId,
        inviteId: params.inviteId,
        authUserId: params.authUserId,
      });
    }

    if (!params.channel) {
      throw new BadRequestException('Canal de envío requerido');
    }

    await this.assertEmployerAdmin(params.authUserId, params.employerId);

    const invite = await this.getPendingInviteOrThrow(params.employerId, params.inviteId);

    const token = this.resolveReusableToken(params.token, invite.tokenPlain);
    const tokenHash = this.hashToken(token);
    const nextEmail = params.overrideEmail?.trim().toLowerCase() || invite.email;
    const nextPhone = this.normalizeInvitePhone(params.overridePhoneE164) ?? invite.phoneE164;
    const now = new Date();

    await this.prisma.employerEmployeeAffiliateInvite.update({
      where: { id: invite.id },
      data: {
        tokenPlain: token,
        tokenHash,
        email: nextEmail,
        phoneE164: nextPhone,
        inviterDisplayName: invite.inviterDisplayName,
        lastSentAt: now,
        lastSentChannel: params.channel,
        sentViaEmailAt: params.channel === 'email' ? now : undefined,
        sentViaWhatsappAt: params.channel === 'whatsapp' ? now : undefined,
        sentCount: { increment: 1 },
      },
    });

    const employer = await this.prisma.employer.findUnique({
      where: { id: params.employerId },
      select: { displayName: true },
    });
    const employerName = employer?.displayName?.trim() || 'tu empresa';
    const employeeFirstName = invite.firstName.trim() || 'Hola';
    const employeeFullName = [invite.firstName, invite.lastName].map((x) => x?.trim() || '').filter(Boolean).join(' ');

    const inviteUrl = buildEmployeeAffiliateInviteUrl(token);

    const metaTemplateName = (process.env.EMPLOYER_EMPLOYEE_AFFILIATE_INVITE_WA_TEMPLATE_NAME ?? '').trim();
    const metaLanguageCode = (process.env.EMPLOYER_EMPLOYEE_AFFILIATE_INVITE_WA_LANGUAGE_CODE ?? 'es_CO').trim() || 'es_CO';
    const buttonIndex = (process.env.EMPLOYER_EMPLOYEE_AFFILIATE_INVITE_WA_BUTTON_URL_PARAM_INDEX ?? '0').trim() || '0';
    const bodyParamKeys =
      (process.env.EMPLOYER_EMPLOYEE_AFFILIATE_INVITE_WA_BODY_PARAM_KEYS ?? 'employeeFirstName,employerName')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
    const bodyParams = bodyParamKeys.map((key) => {
      if (key === 'employeeFirstName') return employeeFirstName;
      if (key === 'employeeFullName') return employeeFullName || employeeFirstName;
      if (key === 'employerName') return employerName;
      if (key === 'inviteUrl') return inviteUrl;
      return '';
    });

    if (params.channel === 'whatsapp' && !metaTemplateName) {
      throw new ServiceUnavailableException('Plantilla de WhatsApp no configurada');
    }
    if (params.channel === 'whatsapp' && !nextPhone?.trim()) {
      throw new BadRequestException('Teléfono requerido para WhatsApp');
    }
    if (params.channel === 'email' && !nextEmail?.trim()) {
      throw new BadRequestException('Email requerido para enviar correo');
    }

    const published = await this.rabbitmq.publishEmployerEvent({
      type: 'EmployerEmployeeAffiliateInviteSendRequested',
      routingKey: 'employers.employee_affiliate_invite.send_requested',
      data: {
        inviteId: invite.id,
        employerId: params.employerId,
        channel: params.channel,
        token,
        inviteUrl,
        employerName,
        employeeFirstName,
        employeeFullName,
        toEmail: nextEmail,
        toE164: nextPhone,
        whatsapp: params.channel === 'whatsapp' ? {
          templateCode: DEFAULT_TEMPLATE_CODE,
          metaTemplateName,
          metaLanguageCode,
          metaBodyParams: bodyParams,
          metaHeaderMediaKey: 'EMPLOYER_EMPLOYEE_AFFILIATE_INVITE',
          metaButtonUrlParam: token,
          metaButtonUrlParamIndex: buttonIndex,
          idempotencyKey: `employer-employee-affiliate-invite:${params.employerId}:${invite.id}:${token}`,
        } : null,
      },
    });

    if (!published) {
      throw new ServiceUnavailableException(
        'No se pudo encolar el envío. Revisa que RabbitMQ esté activo e inténtalo de nuevo.',
      );
    }

    return { ok: true, token };
  }

  private resolveReusableToken(token?: string | null, existingToken?: string | null) {
    const normalized = token?.trim();
    if (normalized) return normalized;
    const normalizedExisting = existingToken?.trim();
    if (normalizedExisting) return normalizedExisting;
    return randomBytes(32).toString('hex');
  }

  private async assertEmployerAdmin(authUserId: string, employerId: string) {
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

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private async getPendingInviteOrThrow(employerId: string, inviteId: string) {
    const invite = await this.prisma.employerEmployeeAffiliateInvite.findFirst({
      where: { id: inviteId, employerId },
    });
    if (!invite) {
      throw new NotFoundException('Invitación no encontrada');
    }
    if (invite.status !== InviteStatus.PENDING) {
      throw new BadRequestException('La invitación ya no está pendiente');
    }
    if (invite.expiresAt < new Date()) {
      await this.prisma.employerEmployeeAffiliateInvite.update({
        where: { id: invite.id },
        data: { status: InviteStatus.EXPIRED },
      });
      throw new BadRequestException('La invitación ha expirado');
    }
    return invite;
  }

  private async refreshInviteTokenForPendingInvite(inviteId: string) {
    const token = randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(token);
    await this.prisma.employerEmployeeAffiliateInvite.update({
      where: { id: inviteId },
      data: { tokenPlain: token, tokenHash },
    });
    return token;
  }

  /** Clave comparable de teléfono (solo dígitos, mín. 8) para detectar duplicados en la misma empresa. */
  private phoneMatchKey(phoneE164?: string | null) {
    const digits = (phoneE164 ?? '').replace(/\D/g, '');
    return digits.length >= 8 ? digits : null;
  }

  /** Cédula/documento normalizado (solo dígitos) para detectar duplicados en la misma empresa. */
  private documentMatchKey(documentId?: string | null) {
    const normalized = normalizeEmployerDocumentId(documentId);
    return normalized && normalized.length >= 5 ? normalized : null;
  }

  /**
   * Elimina invitaciones PENDING de la misma empresa si comparten email, celular o cédula con la nueva.
   * Coincidencia por OR: basta con que coincida uno de los tres campos.
   */
  private async revokeSupersededPendingInvites(
    tx: Prisma.TransactionClient,
    employerId: string,
    email: string | null,
    phoneE164: string | null,
    documentId: string | null,
  ) {
    const emailNorm = email?.trim().toLowerCase() || null;
    const phoneKey = this.phoneMatchKey(phoneE164);
    const documentKey = this.documentMatchKey(documentId);
    if (!emailNorm && !phoneKey && !documentKey) return;

    const pending = await tx.employerEmployeeAffiliateInvite.findMany({
      where: { employerId, status: InviteStatus.PENDING },
      select: { id: true, email: true, phoneE164: true, documentId: true },
    });

    const idsToDelete = pending
      .filter((row) => {
        const rowEmail = row.email?.trim().toLowerCase() || null;
        const rowPhoneKey = this.phoneMatchKey(row.phoneE164);
        const rowDocumentKey = this.documentMatchKey(row.documentId);
        const emailMatch = Boolean(emailNorm && rowEmail && emailNorm === rowEmail);
        const phoneMatch = Boolean(phoneKey && rowPhoneKey && phoneKey === rowPhoneKey);
        const documentMatch = Boolean(documentKey && rowDocumentKey && documentKey === rowDocumentKey);
        return emailMatch || phoneMatch || documentMatch;
      })
      .map((row) => row.id);

    if (!idsToDelete.length) return;

    await tx.employerEmployeeAffiliateInvite.deleteMany({
      where: { id: { in: idsToDelete }, employerId },
    });
  }

  private async findInviteByToken(token: string) {
    const tokenHash = this.hashToken(token);
    const invite = await this.prisma.employerEmployeeAffiliateInvite.findUnique({
      where: { tokenHash },
    });
    if (!invite) {
      throw new NotFoundException('Invitación no encontrada');
    }
    return invite;
  }

  private normalizeInvitePhone(phone?: string | null) {
    const trimmed = phone?.trim();
    if (!trimmed) return null;
    const cleaned = trimmed.replace(/[\s.-]/g, '');
    if (!cleaned) return null;
    return cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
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

  private async resolveInviteForAccept(token: string, normalizedEmail: string, submittedPhone?: string) {
    const invite = await this.findInviteByToken(token);
    if (invite.status !== InviteStatus.PENDING) {
      if (invite.status === InviteStatus.ACCEPTED) {
        throw new BadRequestException('La invitación ya fue aceptada');
      }
      if (invite.status === InviteStatus.REVOKED) {
        throw new BadRequestException('La invitación fue revocada');
      }
      throw new BadRequestException('Invitación inválida');
    }
    if (invite.expiresAt < new Date()) {
      await this.prisma.employerEmployeeAffiliateInvite.update({
        where: { id: invite.id },
        data: { status: InviteStatus.EXPIRED },
      });
      throw new BadRequestException('La invitación ha expirado');
    }

    if (invite.email && invite.email.toLowerCase() !== normalizedEmail) {
      throw new BadRequestException('El email no coincide con la invitación');
    }

    const invitePhone = this.normalizeInvitePhone(invite.phoneE164);
    const normalizedSubmitted = this.normalizeInvitePhone(submittedPhone);
    if (invitePhone && normalizedSubmitted && invitePhone !== normalizedSubmitted) {
      throw new BadRequestException('El teléfono no coincide con la invitación');
    }

    return invite;
  }

  private formatInvite(
    invite: {
      id: string;
      employerId: string;
      firstName: string;
      lastName: string;
      documentId: string;
      email?: string | null;
      phoneE164?: string | null;
      inviterDisplayName?: string | null;
      status: InviteStatus;
      expiresAt: Date;
      createdAt: Date;
      lastSentAt?: Date | null;
      lastSentChannel?: string | null;
      sentViaEmailAt?: Date | null;
      sentViaWhatsappAt?: Date | null;
      sentCount?: number | null;
    },
    token?: string,
  ) {
    return {
      id: invite.id,
      employerId: invite.employerId,
      firstName: invite.firstName,
      lastName: invite.lastName,
      documentId: invite.documentId,
      email: invite.email ?? null,
      phoneE164: invite.phoneE164 ?? null,
      inviterDisplayName: invite.inviterDisplayName ?? null,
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
