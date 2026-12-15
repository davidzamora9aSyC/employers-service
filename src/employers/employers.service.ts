import {
  BadRequestException,
  ConflictException,
  Injectable,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  EmployerEmployeeAffiliateMemberStatus,
  EmployerMemberStatus,
  EmployerOnboardingStep,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RabbitmqService } from '../rabbitmq/rabbitmq.service';
import { FounderPrepareDto } from './dto/founder-prepare.dto';
import { FounderFinalizeDto } from './dto/founder-finalize.dto';
import { FounderRollbackDto } from './dto/founder-rollback.dto';
import { CiiuCatalogService } from './catalogs/ciiu-catalog.service';

@Injectable()
export class EmployersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rabbitmq: RabbitmqService,
    private readonly ciiuCatalog: CiiuCatalogService,
  ) {}

  searchCiiu(params: { q?: string; limit?: number }) {
    return this.ciiuCatalog.search(params);
  }

  async founderPrepare(dto: FounderPrepareDto) {
    const employerId = dto.employerId.trim();
    const taxId = dto.taxId.trim();
    const displayName = dto.displayName.trim();
    const email = dto.email?.trim().toLowerCase();
    const phoneNumber = dto.phoneNumber?.trim();

    const existingTax = await this.prisma.employer.findUnique({
      where: { taxId },
    });
    if (existingTax && existingTax.id !== employerId) {
      throw new ConflictException('El NIT ya esta registrado');
    }

    const existing = await this.prisma.employer.findUnique({
      where: { id: employerId },
    });
    if (existing?.authUserId) {
      throw new ConflictException('La empresa ya tiene cuenta vinculada');
    }

    await this.prisma.employer.upsert({
      where: { id: employerId },
      update: {
        displayName,
        taxId,
        email,
        phoneNumber,
      },
      create: {
        id: employerId,
        authUserId: null,
        displayName,
        taxId,
        email,
        phoneNumber,
        onboardingStep: EmployerOnboardingStep.PROFILE,
      },
    });

    return { employerId };
  }

  async founderFinalize(dto: FounderFinalizeDto) {
    const employerId = dto.employerId.trim();
    const authUserId = dto.authUserId.trim();

    const employer = await this.prisma.employer.findUnique({
      where: { id: employerId },
    });
    if (!employer) {
      throw new NotFoundException('Empresa no encontrada');
    }
    if (employer.authUserId && employer.authUserId !== authUserId) {
      throw new ConflictException('La empresa ya tiene un fundador vinculado');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.employer.update({
        where: { id: employerId },
        data: { authUserId },
      });
      await tx.employerMember.upsert({
        where: { authUserId },
        update: {
          employerId,
          productRole: 'EMPLOYER_ADMIN',
          status: EmployerMemberStatus.ACTIVE,
        },
        create: {
          employerId,
          authUserId,
          productRole: 'EMPLOYER_ADMIN',
          status: EmployerMemberStatus.ACTIVE,
        },
      });
    });

    return { ok: true, employerId, authUserId };
  }

  async founderRollback(dto: FounderRollbackDto) {
    const employerId = dto.employerId.trim();
    const employer = await this.prisma.employer.findUnique({
      where: { id: employerId },
    });
    if (!employer) {
      return { ok: true, deleted: false };
    }
    if (employer.authUserId) {
      throw new BadRequestException(
        'No se puede revertir: la empresa ya tiene cuenta vinculada',
      );
    }
    await this.prisma.employer.delete({ where: { id: employerId } });
    return { ok: true, deleted: true };
  }

  async disableAccountAccess(params: { authUserId: string; employerId?: string }) {
    const authUserId = params.authUserId.trim();
    const employerId = params.employerId?.trim() || undefined;
    if (!authUserId) {
      throw new BadRequestException('authUserId requerido');
    }

    const affiliateMemberships = await this.prisma.employerEmployeeAffiliateMember.findMany({
      where: {
        authUserId,
        ...(employerId ? { employerId } : {}),
      },
      select: {
        employerId: true,
        authUserId: true,
        email: true,
        phoneE164: true,
        documentId: true,
      },
    });

    const [founders, members] = await this.prisma.$transaction([
      this.prisma.employer.updateMany({
        where: {
          authUserId,
          ...(employerId ? { id: employerId } : {}),
        },
        data: { authUserId: null },
      }),
      this.prisma.employerMember.updateMany({
        where: {
          authUserId,
          ...(employerId ? { employerId } : {}),
        },
        data: { status: EmployerMemberStatus.DISABLED },
      }),
    ]);

    let affiliatesRemoved = 0;
    let employeeInvitesRevoked = 0;
    for (const membership of affiliateMemberships) {
      const deleted = await this.prisma.$transaction(async (tx) => {
        const deletedMember = await tx.employerEmployeeAffiliateMember.deleteMany({
          where: {
            employerId: membership.employerId,
            authUserId: membership.authUserId,
          },
        });

        const pendingInvites = await tx.employerEmployeeAffiliateInvite.findMany({
          where: {
            employerId: membership.employerId,
            status: 'PENDING',
          },
          select: {
            id: true,
            email: true,
            phoneE164: true,
            documentId: true,
          },
        });

        const normalizedEmail = membership.email?.trim().toLowerCase() || null;
        const normalizedPhone = membership.phoneE164?.trim() || null;
        const normalizedDocumentId = membership.documentId.trim();

        const inviteIdsToRevoke = pendingInvites
          .filter((invite) => {
            const inviteEmail = invite.email?.trim().toLowerCase() || null;
            const invitePhone = invite.phoneE164?.trim() || null;
            const inviteDocumentId = invite.documentId.trim();
            return (
              (normalizedEmail && inviteEmail && normalizedEmail === inviteEmail) ||
              (normalizedPhone && invitePhone && normalizedPhone === invitePhone) ||
              (normalizedDocumentId && inviteDocumentId && normalizedDocumentId === inviteDocumentId)
            );
          })
          .map((invite) => invite.id);

        const revokedInvites = inviteIdsToRevoke.length
          ? await tx.employerEmployeeAffiliateInvite.updateMany({
              where: {
                employerId: membership.employerId,
                id: { in: inviteIdsToRevoke },
                status: 'PENDING',
              },
              data: { status: 'REVOKED' },
            })
          : { count: 0 };

        return {
          affiliatesRemoved: deletedMember.count,
          employeeInvitesRevoked: revokedInvites.count,
        };
      });

      affiliatesRemoved += deleted.affiliatesRemoved;
      employeeInvitesRevoked += deleted.employeeInvitesRevoked;
    }

    const employerIdsToReview = employerId
      ? [employerId]
      : [
          ...(await this.prisma.employer.findMany({
            where: { authUserId: null },
            select: { id: true },
          })).map((item) => item.id),
        ];

    let archivedEmployers = 0;
    for (const candidateEmployerId of employerIdsToReview) {
      const employer = await this.prisma.employer.findUnique({
        where: { id: candidateEmployerId },
        select: {
          id: true,
          authUserId: true,
          taxId: true,
        },
      });
      if (!employer || employer.authUserId || !employer.taxId) {
        continue;
      }

      const [activeAdminMembers, activeAffiliates] = await Promise.all([
        this.prisma.employerMember.count({
          where: {
            employerId: candidateEmployerId,
            productRole: 'EMPLOYER_ADMIN',
            status: EmployerMemberStatus.ACTIVE,
          },
        }),
        this.prisma.employerEmployeeAffiliateMember.count({
          where: {
            employerId: candidateEmployerId,
            status: EmployerEmployeeAffiliateMemberStatus.ACTIVE,
          },
        }),
      ]);

      if (activeAdminMembers > 0) {
        continue;
      }

      await this.prisma.employer.update({
        where: { id: candidateEmployerId },
        data: {
          taxId: null,
        },
      });
      archivedEmployers += 1;
    }

    return {
      ok: true,
      foundersDisabled: founders.count,
      membersDisabled: members.count,
      affiliatesDisabled: affiliatesRemoved,
      employeeInvitesRevoked,
      archivedEmployers,
    };
  }

  async getAccountDeletionImpact(params: { authUserId: string; employerId?: string }) {
    const authUserId = params.authUserId.trim();
    const employerId = params.employerId?.trim() || null;
    if (!authUserId) {
      throw new BadRequestException('authUserId requerido');
    }

    const employers = await this.prisma.employer.findMany({
      where: {
        ...(employerId ? { id: employerId } : {}),
        OR: [
          { authUserId },
          {
            members: {
              some: {
                authUserId,
              },
            },
          },
        ],
      },
      select: {
        id: true,
        displayName: true,
        taxId: true,
        authUserId: true,
      },
    });

    const items = await Promise.all(
      employers.map(async (employer) => {
        const [activeAdminCount, activeAffiliateCount, activeNonTargetAdminCount] = await Promise.all([
          this.prisma.employerMember.count({
            where: {
              employerId: employer.id,
              productRole: 'EMPLOYER_ADMIN',
              status: EmployerMemberStatus.ACTIVE,
            },
          }),
          this.prisma.employerEmployeeAffiliateMember.count({
            where: {
              employerId: employer.id,
              status: EmployerEmployeeAffiliateMemberStatus.ACTIVE,
            },
          }),
          this.prisma.employerMember.count({
            where: {
              employerId: employer.id,
              productRole: 'EMPLOYER_ADMIN',
              status: EmployerMemberStatus.ACTIVE,
              authUserId: { not: authUserId },
            },
          }),
        ]);

        const founderAfterRemoval = employer.authUserId && employer.authUserId !== authUserId;

        return {
          employerId: employer.id,
          displayName: employer.displayName,
          taxId: employer.taxId,
          isFounder: employer.authUserId === authUserId,
          activeAdminCount,
          activeAffiliateCount,
          wouldArchiveCompany: !founderAfterRemoval && activeNonTargetAdminCount === 0,
        };
      }),
    );

    return { items };
  }

  async listAdminCompanies(params: { page?: number; limit?: number; q?: string }) {
    const page = Math.max(1, Number(params.page ?? 1));
    const limit = Math.min(Math.max(Number(params.limit ?? 20), 1), 100);
    const skip = (page - 1) * limit;
    const q = params.q?.trim() || '';

    const activeCompanyWhere = {
      OR: [
        { taxId: { not: null } },
        { authUserId: { not: null } },
        {
          members: {
            some: {
              productRole: 'EMPLOYER_ADMIN',
              status: EmployerMemberStatus.ACTIVE,
            },
          },
        },
        {
          employeeAffiliateMembers: {
            some: {
              status: EmployerEmployeeAffiliateMemberStatus.ACTIVE,
            },
          },
        },
      ],
    };

    const searchWhere = q
      ? {
          OR: [
            { id: { equals: q } },
            { displayName: { contains: q, mode: 'insensitive' as const } },
            { taxId: { contains: q, mode: 'insensitive' as const } },
            { email: { contains: q, mode: 'insensitive' as const } },
            { phoneNumber: { contains: q } },
          ],
        }
      : undefined;

    const where = searchWhere
      ? {
          AND: [activeCompanyWhere, searchWhere],
        }
      : activeCompanyWhere;

    const [items, total] = await this.prisma.$transaction([
      this.prisma.employer.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          displayName: true,
          taxId: true,
          email: true,
          phoneNumber: true,
          authUserId: true,
          onboardingStep: true,
          createdAt: true,
          updatedAt: true,
          _count: {
            select: {
              members: true,
              employeeAffiliateMembers: true,
            },
          },
        },
      }),
      this.prisma.employer.count({ where }),
    ]);

    const normalizedItems = await Promise.all(
      items.map(async (item) => {
        const activeAdminCount = await this.prisma.employerMember.count({
          where: {
            employerId: item.id,
            productRole: 'EMPLOYER_ADMIN',
            status: EmployerMemberStatus.ACTIVE,
          },
        });

        return {
          id: item.id,
          displayName: item.displayName,
          taxId: item.taxId,
          email: item.email,
          phoneNumber: item.phoneNumber,
          founderAuthUserId: item.authUserId,
          onboardingStep: item.onboardingStep,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          activeAdminCount,
          activeAffiliateCount: item._count.employeeAffiliateMembers,
          archived: !item.taxId,
        };
      }),
    );

    return {
      items: normalizedItems,
      page,
      limit,
      total,
    };
  }

  async archiveCompany(employerId: string) {
    const normalizedEmployerId = employerId.trim();
    if (!normalizedEmployerId) {
      throw new BadRequestException('Employer requerido');
    }

    const employer = await this.prisma.employer.findUnique({
      where: { id: normalizedEmployerId },
      include: {
        members: {
          select: {
            authUserId: true,
          },
        },
        employeeAffiliateMembers: {
          select: {
            authUserId: true,
          },
        },
      },
    });
    if (!employer) {
      throw new NotFoundException('Empresa no encontrada');
    }

    const affectedAuthUserIds = Array.from(
      new Set(
        [
          employer.authUserId,
          ...employer.members.map((member) => member.authUserId),
          ...employer.employeeAffiliateMembers.map((member) => member.authUserId),
        ].filter((value): value is string => Boolean(value?.trim())),
      ),
    );

    const [founders, members, affiliates, invites, employeeInvites] = await this.prisma.$transaction([
      this.prisma.employer.updateMany({
        where: { id: normalizedEmployerId },
        data: {
          authUserId: null,
          taxId: null,
        },
      }),
      this.prisma.employerMember.updateMany({
        where: { employerId: normalizedEmployerId },
        data: { status: EmployerMemberStatus.DISABLED },
      }),
      this.prisma.employerEmployeeAffiliateMember.updateMany({
        where: { employerId: normalizedEmployerId },
        data: { status: EmployerEmployeeAffiliateMemberStatus.DISABLED },
      }),
      this.prisma.employerInvite.updateMany({
        where: { employerId: normalizedEmployerId, status: 'PENDING' },
        data: { status: 'REVOKED' },
      }),
      this.prisma.employerEmployeeAffiliateInvite.updateMany({
        where: { employerId: normalizedEmployerId, status: 'PENDING' },
        data: { status: 'REVOKED' },
      }),
    ]);

    return {
      ok: true,
      employerId: normalizedEmployerId,
      foundersDisabled: founders.count,
      membersDisabled: members.count,
      affiliatesDisabled: affiliates.count,
      invitesRevoked: invites.count,
      employeeInvitesRevoked: employeeInvites.count,
      affectedAuthUserIds,
    };
  }

  async upsertFromAuthRegistration(params: {
    id: string;
    authUserId: string;
    displayName: string;
    taxId?: string;
    phoneNumber?: string;
    email?: string;
    firstName?: string;
    lastName?: string;
  }) {
    const existing = await this.prisma.employer.findUnique({
      where: { id: params.id },
    });

    if (existing?.authUserId) {
      if (existing.authUserId !== params.authUserId) {
        throw new ConflictException('La empresa ya tiene otro fundador vinculado');
      }
      await this.prisma.employer.update({
        where: { id: params.id },
        data: {
          displayName: params.displayName,
          taxId: params.taxId,
          phoneNumber: params.phoneNumber,
          email: params.email,
        },
      });
      await this.upsertMember({
        employerId: params.id,
        authUserId: params.authUserId,
        productRole: 'EMPLOYER_ADMIN',
        firstName: params.firstName,
        lastName: params.lastName,
      });
      return;
    }

    if (existing && !existing.authUserId) {
      await this.founderFinalize({
        employerId: params.id,
        authUserId: params.authUserId,
      });
      await this.prisma.employer.update({
        where: { id: params.id },
        data: {
          displayName: params.displayName,
          taxId: params.taxId ?? existing.taxId,
          phoneNumber: params.phoneNumber,
          email: params.email,
        },
      });
      return;
    }

    await this.prisma.employer.upsert({
      where: { id: params.id },
      update: {
        authUserId: params.authUserId,
        displayName: params.displayName,
        taxId: params.taxId,
        phoneNumber: params.phoneNumber,
        email: params.email,
      },
      create: {
        id: params.id,
        authUserId: params.authUserId,
        displayName: params.displayName,
        taxId: params.taxId,
        phoneNumber: params.phoneNumber,
        email: params.email,
        onboardingStep: EmployerOnboardingStep.PROFILE,
      },
    });
    await this.upsertMember({
      employerId: params.id,
      authUserId: params.authUserId,
      productRole: 'EMPLOYER_ADMIN',
      firstName: params.firstName,
      lastName: params.lastName,
    });
  }

  async upsertMember(params: {
    employerId: string;
    authUserId: string;
    productRole: string;
    firstName?: string;
    lastName?: string;
  }) {
    await this.prisma.employerMember.upsert({
      where: { authUserId: params.authUserId },
      update: {
        employerId: params.employerId,
        productRole: params.productRole,
        ...(params.firstName ? { firstName: params.firstName.trim() } : {}),
        ...(params.lastName ? { lastName: params.lastName.trim() } : {}),
        status: EmployerMemberStatus.ACTIVE,
      },
      create: {
        employerId: params.employerId,
        authUserId: params.authUserId,
        productRole: params.productRole,
        firstName: params.firstName?.trim() || null,
        lastName: params.lastName?.trim() || null,
        status: EmployerMemberStatus.ACTIVE,
      },
    });
  }

  async getMe(authUserId: string, employerIdHeader?: string) {
    const employer = await this.resolveEmployerForUser(authUserId, employerIdHeader);
    const currentUser = await this.resolveCurrentEmployerUser(authUserId, employer.id);
    return this.formatEmployer(employer, currentUser);
  }

  async updateProfile(
    authUserId: string,
    employerIdHeader: string | undefined,
    dto: {
      displayName?: string;
      taxId?: string;
      phoneNumber?: string;
      email?: string;
      ciiuCode?: string;
      website?: string;
    },
  ) {
    const employer = await this.resolveEmployerForUser(authUserId, employerIdHeader);
    await this.assertEmployerAdmin(authUserId, employer.id);

    const nextTaxId = dto.taxId !== undefined ? dto.taxId.trim() || null : undefined;
    if (nextTaxId) {
      const existingTax = await this.prisma.employer.findUnique({
        where: { taxId: nextTaxId },
      });
      if (existingTax && existingTax.id !== employer.id) {
        throw new ConflictException('El NIT ya está registrado');
      }
    }

    const updated = await this.prisma.employer.update({
      where: { id: employer.id },
      data: {
        ...(dto.displayName !== undefined ? { displayName: dto.displayName.trim() } : {}),
        ...(nextTaxId !== undefined ? { taxId: nextTaxId } : {}),
        ...(dto.phoneNumber !== undefined ? { phoneNumber: dto.phoneNumber.trim() || null } : {}),
        ...(dto.email !== undefined ? { email: dto.email.trim().toLowerCase() || null } : {}),
        ...(dto.ciiuCode !== undefined ? { ciiuCode: dto.ciiuCode.trim() || null } : {}),
        ...(dto.website !== undefined ? { website: dto.website.trim() || null } : {}),
      },
    });

    return this.formatEmployer(updated);
  }

  private async resolveEmployerForUser(authUserId: string, employerIdHeader?: string) {
    const employerId = employerIdHeader?.trim();
    if (employerId) {
      return this.getMeForEmployer(authUserId, employerId);
    }
    const employer = await this.prisma.employer.findFirst({
      where: {
        OR: [
          { authUserId },
          { members: { some: { authUserId, status: EmployerMemberStatus.ACTIVE } } },
        ],
      },
    });
    if (!employer) {
      throw new NotFoundException('Empresa no encontrada');
    }
    return employer;
  }

  private formatEmployer(
    employer: {
    id: string;
    authUserId: string | null;
    displayName: string;
    taxId: string | null;
    phoneNumber: string | null;
    email: string | null;
    ciiuCode?: string | null;
    website?: string | null;
    onboardingStep: EmployerOnboardingStep;
    },
    currentUser?: {
      authUserId: string;
      firstName: string | null;
      lastName: string | null;
      fullName: string | null;
      productRole: string;
    } | null,
  ) {
    return {
      id: employer.id,
      authUserId: employer.authUserId,
      displayName: employer.displayName,
      taxId: employer.taxId,
      phoneNumber: employer.phoneNumber,
      email: employer.email,
      ciiuCode: employer.ciiuCode ?? null,
      website: employer.website ?? null,
      onboardingStep: employer.onboardingStep,
      currentUser: currentUser ?? null,
    };
  }

  private async resolveCurrentEmployerUser(authUserId: string, employerId: string) {
    const membership = await this.prisma.employerMember.findFirst({
      where: {
        employerId,
        authUserId,
        status: EmployerMemberStatus.ACTIVE,
      },
      select: {
        authUserId: true,
        firstName: true,
        lastName: true,
        productRole: true,
      },
    });

    if (membership) {
      const fullName = [membership.firstName, membership.lastName]
        .map((value) => value?.trim() || '')
        .filter(Boolean)
        .join(' ')
        .trim();
      return {
        authUserId: membership.authUserId,
        firstName: membership.firstName?.trim() || null,
        lastName: membership.lastName?.trim() || null,
        fullName: fullName || null,
        productRole: membership.productRole,
      };
    }

    return null;
  }

  private async getMeForEmployer(authUserId: string, employerId: string) {
    const employer = await this.prisma.employer.findUnique({
      where: { id: employerId },
    });
    if (!employer) {
      throw new NotFoundException('Empresa no encontrada');
    }
    if (employer.authUserId === authUserId) {
      return employer;
    }
    const membership = await this.prisma.employerMember.findFirst({
      where: {
        employerId,
        authUserId,
        status: EmployerMemberStatus.ACTIVE,
      },
    });
    if (!membership) {
      throw new ForbiddenException('No autorizado');
    }
    return employer;
  }

  async assertAuthUser(employerId: string, authUserId: string) {
    const employer = await this.prisma.employer.findUnique({
      where: { id: employerId },
    });
    if (!employer) {
      throw new ForbiddenException('No autorizado');
    }
    if (employer.authUserId === authUserId) {
      return employer;
    }
    const membership = await this.prisma.employerMember.findFirst({
      where: {
        employerId,
        authUserId,
        status: EmployerMemberStatus.ACTIVE,
      },
    });
    if (!membership) {
      throw new ForbiddenException('No autorizado');
    }
    return employer;
  }

  async completeOnboarding(authUserId: string, employerIdHeader?: string) {
    const employer = await this.resolveEmployerForUser(authUserId, employerIdHeader);
    await this.prisma.employer.update({
      where: { id: employer.id },
      data: { onboardingStep: EmployerOnboardingStep.COMPLETE },
    });
    await this.rabbitmq.publishEmployerEvent({
      type: 'EmployerProfileCompleted',
      routingKey: 'employers.profile_completed',
      data: {
        authUserId,
        employerId: employer.id,
      },
    });
    return { ok: true, employerId: employer.id };
  }

  async getOnboardingStatus(authUserId: string, employerIdHeader?: string) {
    const employer = await this.resolveEmployerForUser(authUserId, employerIdHeader);
    const step = employer.onboardingStep ?? EmployerOnboardingStep.PROFILE;
    return {
      step,
      completed: step === EmployerOnboardingStep.COMPLETE,
    };
  }

  async setOnboardingStep(authUserId: string, step: EmployerOnboardingStep, employerIdHeader?: string) {
    const employer = await this.resolveEmployerForUser(authUserId, employerIdHeader);
    const current = employer.onboardingStep ?? EmployerOnboardingStep.PROFILE;
    const next = this.advanceOnboardingStep(current, step);
    if (next === current) {
      return { ok: true, step: current, completed: current === EmployerOnboardingStep.COMPLETE };
    }
    const updated = await this.prisma.employer.update({
      where: { id: employer.id },
      data: { onboardingStep: next },
      select: { onboardingStep: true },
    });
    const updatedStep = updated.onboardingStep ?? EmployerOnboardingStep.PROFILE;
    return { ok: true, step: updatedStep, completed: updatedStep === EmployerOnboardingStep.COMPLETE };
  }

  private getOnboardingStepRank(step: EmployerOnboardingStep) {
    switch (step) {
      case EmployerOnboardingStep.PROFILE:
        return 1;
      case EmployerOnboardingStep.TEAM:
        return 2;
      case EmployerOnboardingStep.EXPLORE:
        return 3;
      case EmployerOnboardingStep.COMPLETE:
        return 4;
      default:
        return 1;
    }
  }

  private advanceOnboardingStep(current: EmployerOnboardingStep, target: EmployerOnboardingStep) {
    return this.getOnboardingStepRank(target) > this.getOnboardingStepRank(current) ? target : current;
  }

  async getCarePolicy(authUserId: string, employerIdHeader?: string) {
    const employer = await this.resolveEmployerForUser(authUserId, employerIdHeader);
    await this.assertEmployerAdmin(authUserId, employer.id);

    const policy = await this.prisma.employerCarePolicy.upsert({
      where: { employerId: employer.id },
      update: {},
      create: { employerId: employer.id },
    });

    return {
      employerId: employer.id,
      requireTicketForCorporateCoverage: policy.requireTicketForCorporateCoverage,
      allowImplicitCareRequestOnBooking: policy.allowImplicitCareRequestOnBooking,
      noShowNotifyEmployer: policy.noShowNotifyEmployer,
      updatedAt: policy.updatedAt.toISOString(),
    };
  }

  async listAdminMembers(authUserId: string, employerIdHeader?: string, includeDisabled = false) {
    const employer = await this.resolveEmployerForUser(authUserId, employerIdHeader);
    await this.assertEmployerAdmin(authUserId, employer.id);

    const members = await this.prisma.employerMember.findMany({
      where: {
        employerId: employer.id,
        productRole: 'EMPLOYER_ADMIN',
        ...(includeDisabled ? {} : { status: EmployerMemberStatus.ACTIVE }),
      },
      orderBy: [
        { status: 'asc' },
        { createdAt: 'asc' },
      ],
      select: {
        id: true,
        employerId: true,
        authUserId: true,
        firstName: true,
        lastName: true,
        productRole: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    const items = members.map((member) => {
      const fullName = [member.firstName, member.lastName]
        .map((value) => value?.trim() || '')
        .filter(Boolean)
        .join(' ')
        .trim();

      return {
        id: member.id,
        employerId: member.employerId,
        authUserId: member.authUserId,
        firstName: member.firstName?.trim() || null,
        lastName: member.lastName?.trim() || null,
        fullName: fullName || null,
        productRole: member.productRole,
        status: member.status,
        createdAt: member.createdAt.toISOString(),
        updatedAt: member.updatedAt.toISOString(),
        joinedAt: member.createdAt.toISOString(),
        isFounder: employer.authUserId === member.authUserId,
        isCurrentUser: authUserId === member.authUserId,
      };
    });

    if (employer.authUserId && !items.some((item) => item.authUserId === employer.authUserId)) {
      items.unshift({
        id: `founder:${employer.id}`,
        employerId: employer.id,
        authUserId: employer.authUserId,
        firstName: null,
        lastName: null,
        fullName: null,
        productRole: 'EMPLOYER_ADMIN',
        status: EmployerMemberStatus.ACTIVE,
        createdAt: employer.createdAt.toISOString(),
        updatedAt: employer.updatedAt.toISOString(),
        joinedAt: employer.createdAt.toISOString(),
        isFounder: true,
        isCurrentUser: authUserId === employer.authUserId,
      });
    }

    return items;
  }

  async updateCarePolicy(
    authUserId: string,
    employerIdHeader: string | undefined,
    dto: { requireTicketForCorporateCoverage?: boolean; allowImplicitCareRequestOnBooking?: boolean; noShowNotifyEmployer?: boolean },
  ) {
    const employer = await this.resolveEmployerForUser(authUserId, employerIdHeader);
    await this.assertEmployerAdmin(authUserId, employer.id);

    const updated = await this.prisma.employerCarePolicy.upsert({
      where: { employerId: employer.id },
      create: {
        employerId: employer.id,
        requireTicketForCorporateCoverage: dto.requireTicketForCorporateCoverage ?? true,
        allowImplicitCareRequestOnBooking: dto.allowImplicitCareRequestOnBooking ?? false,
        noShowNotifyEmployer: dto.noShowNotifyEmployer ?? false,
      },
      update: {
        ...(dto.requireTicketForCorporateCoverage !== undefined ? { requireTicketForCorporateCoverage: dto.requireTicketForCorporateCoverage } : {}),
        ...(dto.allowImplicitCareRequestOnBooking !== undefined ? { allowImplicitCareRequestOnBooking: dto.allowImplicitCareRequestOnBooking } : {}),
        ...(dto.noShowNotifyEmployer !== undefined ? { noShowNotifyEmployer: dto.noShowNotifyEmployer } : {}),
      },
    });

    return {
      employerId: employer.id,
      requireTicketForCorporateCoverage: updated.requireTicketForCorporateCoverage,
      allowImplicitCareRequestOnBooking: updated.allowImplicitCareRequestOnBooking,
      noShowNotifyEmployer: updated.noShowNotifyEmployer,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async getInternalCarePolicy(employerId: string) {
    const resolvedEmployerId = employerId.trim();
    if (!resolvedEmployerId) {
      throw new BadRequestException('Employer requerido');
    }

    const employer = await this.prisma.employer.findUnique({
      where: { id: resolvedEmployerId },
      select: { id: true },
    });
    if (!employer) {
      throw new NotFoundException('Empresa no encontrada');
    }

    const policy = await this.prisma.employerCarePolicy.upsert({
      where: { employerId: resolvedEmployerId },
      update: {},
      create: { employerId: resolvedEmployerId },
    });

    return {
      employerId: resolvedEmployerId,
      requireTicketForCorporateCoverage: policy.requireTicketForCorporateCoverage,
      allowImplicitCareRequestOnBooking: policy.allowImplicitCareRequestOnBooking,
      noShowNotifyEmployer: policy.noShowNotifyEmployer,
      updatedAt: policy.updatedAt.toISOString(),
    };
  }

  async getAdminSummaries(employerIds: string[]) {
    const ids = Array.from(
      new Set(
        employerIds
          .map((employerId) => employerId.trim())
          .filter(Boolean),
      ),
    );
    if (!ids.length) {
      return { items: [] };
    }

    const rows = await this.prisma.employer.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        displayName: true,
        taxId: true,
        onboardingStep: true,
      },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));

    return {
      items: ids.map((employerId) => {
        const row = byId.get(employerId);
        return {
          employerId,
          displayName: row?.displayName ?? null,
          taxId: row?.taxId ?? null,
          onboardingStep: row?.onboardingStep ?? null,
        };
      }),
    };
  }

  async syncDemoEmployer(input: { employerId: string; mode: 'FRESH' | 'READY' }) {
    const employer = await this.prisma.employer.findUnique({ where: { id: input.employerId } });
    if (!employer) {
      throw new NotFoundException('Empresa demo no encontrada');
    }
    await this.prisma.employer.update({
      where: { id: employer.id },
      data: {
        onboardingStep: input.mode === 'READY' ? EmployerOnboardingStep.COMPLETE : EmployerOnboardingStep.PROFILE,
      },
    });
    return { ok: true, employerId: employer.id };
  }

  async syncDemoMember(input: {
    employerId: string;
    authUserId: string;
    productRole: string;
    firstName?: string;
    lastName?: string;
  }) {
    const employer = await this.prisma.employer.findUnique({ where: { id: input.employerId } });
    if (!employer) {
      throw new NotFoundException('Empresa demo no encontrada');
    }
    await this.upsertMember({
      employerId: employer.id,
      authUserId: input.authUserId,
      productRole: input.productRole === 'EMPLOYER_ADMIN' ? 'EMPLOYER_ADMIN' : 'EMPLOYER_BILLING',
      firstName: input.firstName,
      lastName: input.lastName,
    });
    return { ok: true, employerId: employer.id };
  }

  private async assertEmployerAdmin(authUserId: string, employerId: string) {
    const employer = await this.prisma.employer.findUnique({ where: { id: employerId } });
    if (!employer) {
      throw new ForbiddenException('No autorizado');
    }
    if (employer.authUserId === authUserId) {
      return;
    }
    const membership = await this.prisma.employerMember.findFirst({
      where: { employerId, authUserId, productRole: 'EMPLOYER_ADMIN', status: EmployerMemberStatus.ACTIVE },
    });
    if (!membership) {
      throw new ForbiddenException('No autorizado');
    }
  }
}
