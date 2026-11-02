import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EmployerEmployeeAffiliateMemberStatus, EmployerMemberStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeEmployerDocumentId } from './employer-document-id.util';

@Injectable()
export class EmployerEmployeeAffiliateMembersService {
  constructor(private readonly prisma: PrismaService) {}

  async listForEmployer(employerId: string, authUserId: string, includeDisabled = false) {
    await this.assertEmployerAdmin(authUserId, employerId);
    const rows = await this.prisma.employerEmployeeAffiliateMember.findMany({
      where: {
        employerId,
        ...(includeDisabled ? {} : { status: EmployerEmployeeAffiliateMemberStatus.ACTIVE }),
      },
      orderBy: [{ status: 'asc' }, { joinedAt: 'desc' }],
    });
    return rows.map((row) => this.formatMember(row));
  }

  async getByLookup(employerId: string, requesterAuthUserId: string, lookup: string) {
    await this.assertEmployerAdmin(requesterAuthUserId, employerId);
    const trimmed = lookup.trim();
    if (!trimmed) {
      throw new NotFoundException('Empleado no encontrado');
    }

    if (this.isAuthUserIdLookup(trimmed)) {
      const row = await this.prisma.employerEmployeeAffiliateMember.findFirst({
        where: { employerId, authUserId: trimmed },
      });
      if (!row) {
        throw new NotFoundException('Empleado no encontrado');
      }
      return this.formatMember(row);
    }

    const documentId = normalizeEmployerDocumentId(trimmed);
    if (!documentId) {
      throw new NotFoundException('Empleado no encontrado');
    }

    const row = await this.prisma.employerEmployeeAffiliateMember.findFirst({
      where: { employerId, documentId },
    });
    if (!row) {
      throw new NotFoundException('Empleado no encontrado');
    }
    return this.formatMember(row);
  }

  /** Una cédula por empresa (documentId guardado solo con dígitos). */
  async assertDocumentAvailableForEmployer(params: {
    employerId: string;
    documentId: string;
    excludeAuthUserId?: string;
  }) {
    const normalized = normalizeEmployerDocumentId(params.documentId);
    if (!normalized) {
      throw new BadRequestException('La cédula es obligatoria');
    }

    const existing = await this.prisma.employerEmployeeAffiliateMember.findFirst({
      where: {
        employerId: params.employerId,
        documentId: normalized,
        ...(params.excludeAuthUserId ? { authUserId: { not: params.excludeAuthUserId } } : {}),
      },
      select: { firstName: true, lastName: true },
    });

    if (!existing) {
      return;
    }

    const name = [existing.firstName, existing.lastName].map((x) => x?.trim() || '').filter(Boolean).join(' ');
    throw new ConflictException(
      name
        ? `Ya hay un empleado afiliado con esta cédula (${name}).`
        : 'Ya hay un empleado afiliado con esta cédula en la empresa.',
    );
  }

  async resolveActiveByAuthUserId(authUserId: string) {
    const member = await this.prisma.employerEmployeeAffiliateMember.findFirst({
      where: { authUserId, status: 'ACTIVE' },
      select: { employerId: true, authUserId: true, patientId: true },
    });
    if (!member) {
      throw new NotFoundException('Afiliación no encontrada');
    }
    return {
      employerId: member.employerId,
      authUserId: member.authUserId,
      patientId: member.patientId ?? null,
    };
  }

  async assertBelongsToEmployer(params: { employerId: string; authUserId: string }) {
    const member = await this.prisma.employerEmployeeAffiliateMember.findFirst({
      where: { employerId: params.employerId, authUserId: params.authUserId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!member) {
      throw new ForbiddenException('Afiliación inválida');
    }
    return { ok: true as const };
  }

  async removeMember(employerId: string, requesterAuthUserId: string, lookup: string) {
    await this.assertEmployerAdmin(requesterAuthUserId, employerId);
    const member = await this.resolveMemberForLookup(employerId, lookup);
    const cleanup = await this.deleteAffiliateMemberAndPendingInvites({
      employerId,
      authUserId: member.authUserId,
      email: member.email,
      phoneE164: member.phoneE164,
      documentId: member.documentId,
    });

    return {
      ok: true,
      employerId,
      authUserId: member.authUserId,
      memberDeleted: cleanup.memberDeleted,
      invitesRevoked: cleanup.invitesRevoked,
    };
  }

  async deleteAffiliateMemberAndPendingInvites(params: {
    employerId: string;
    authUserId: string;
    email?: string | null;
    phoneE164?: string | null;
    documentId?: string | null;
  }) {
    const email = params.email?.trim().toLowerCase() || null;
    const phoneE164 = params.phoneE164?.trim() || null;
    const documentId = normalizeEmployerDocumentId(params.documentId);

    const result = await this.prisma.$transaction(async (tx) => {
      const deletedMember = await tx.employerEmployeeAffiliateMember.deleteMany({
        where: {
          employerId: params.employerId,
          authUserId: params.authUserId,
        },
      });

      const pendingInvites = await tx.employerEmployeeAffiliateInvite.findMany({
        where: {
          employerId: params.employerId,
          status: 'PENDING',
        },
        select: {
          id: true,
          email: true,
          phoneE164: true,
          documentId: true,
        },
      });

      const inviteIdsToRevoke = pendingInvites
        .filter((invite) => {
          const inviteEmail = invite.email?.trim().toLowerCase() || null;
          const invitePhone = invite.phoneE164?.trim() || null;
          const inviteDocumentId = normalizeEmployerDocumentId(invite.documentId);
          return (
            (email && inviteEmail && email === inviteEmail) ||
            (phoneE164 && invitePhone && phoneE164 === invitePhone) ||
            (documentId && inviteDocumentId && documentId === inviteDocumentId)
          );
        })
        .map((invite) => invite.id);

      let revokedInvites = 0;
      if (inviteIdsToRevoke.length) {
        const revoked = await tx.employerEmployeeAffiliateInvite.updateMany({
          where: {
            employerId: params.employerId,
            id: { in: inviteIdsToRevoke },
            status: 'PENDING',
          },
          data: { status: 'REVOKED' },
        });
        revokedInvites = revoked.count;
      }

      return {
        memberDeleted: deletedMember.count,
        invitesRevoked: revokedInvites,
      };
    });

    return result;
  }

  private async resolveMemberForLookup(employerId: string, lookup: string) {
    const trimmed = lookup.trim();
    if (!trimmed) {
      throw new NotFoundException('Empleado no encontrado');
    }

    if (this.isAuthUserIdLookup(trimmed)) {
      const row = await this.prisma.employerEmployeeAffiliateMember.findFirst({
        where: { employerId, authUserId: trimmed },
      });
      if (!row) {
        throw new NotFoundException('Empleado no encontrado');
      }
      return row;
    }

    const documentId = normalizeEmployerDocumentId(trimmed);
    if (!documentId) {
      throw new NotFoundException('Empleado no encontrado');
    }

    const row = await this.prisma.employerEmployeeAffiliateMember.findFirst({
      where: { employerId, documentId },
    });
    if (!row) {
      throw new NotFoundException('Empleado no encontrado');
    }
    return row;
  }

  private async assertEmployerAdmin(authUserId: string, employerId: string) {
    const employer = await this.prisma.employer.findUnique({ where: { id: employerId } });
    if (!employer) {
      throw new ForbiddenException('No tienes permisos para ver empleados de esta empresa');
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
      throw new ForbiddenException('No tienes permisos para ver empleados de esta empresa');
    }
  }

  private isAuthUserIdLookup(value: string) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  }

  private formatMember(row: {
    id: string;
    employerId: string;
    authUserId: string;
    patientId: string | null;
    firstName: string | null;
    lastName: string | null;
    documentId: string | null;
    email: string | null;
    phoneE164: string | null;
    status: EmployerEmployeeAffiliateMemberStatus;
    joinedAt: Date;
    createdAt: Date;
  }) {
    return {
      id: row.id,
      employerId: row.employerId,
      authUserId: row.authUserId,
      patientId: row.patientId,
      firstName: row.firstName,
      lastName: row.lastName,
      documentId: row.documentId,
      email: row.email,
      phoneE164: row.phoneE164,
      status: row.status,
      joinedAt: row.joinedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }
}
