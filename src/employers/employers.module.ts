import { Module } from '@nestjs/common';
import { EmployersService } from './employers.service';
import { EmployersController } from './employers.controller';
import { FounderInternalController } from './founder-internal.controller';
import { AccountAccessInternalController } from './account-access-internal.controller';
import { EmployerInvitesController } from './employer-invites.controller';
import { EmployerInvitesService } from './employer-invites.service';
import { EmployerEmployeeAffiliateInvitesController } from './employer-employee-affiliate-invites.controller';
import { EmployerEmployeeAffiliateInvitesService } from './employer-employee-affiliate-invites.service';
import { EmployerEmployeeAffiliateMembersService } from './employer-employee-affiliate-members.service';
import { EmployerEmployeeAffiliateMembersController } from './employer-employee-affiliate-members.controller';
import { EmployeeAffiliatesInternalController } from './employee-affiliates-internal.controller';
import { EmployerBookingInternalController } from './booking-internal.controller';
import { EmployerAdminInternalController } from './admin-internal.controller';
import { DemoInternalController } from './demo-internal.controller';
import { CommunicationClientService } from './communication-client.service';
import { AuthClientService } from './auth-client.service';
import { AuthEventsConsumer } from './auth-events.consumer';
import { RabbitmqService } from '../rabbitmq/rabbitmq.service';
import { InternalServiceGuard } from '../common/guards/internal-service.guard';
import { CiiuCatalogService } from './catalogs/ciiu-catalog.service';

@Module({
  controllers: [
    EmployersController,
    FounderInternalController,
    AccountAccessInternalController,
    EmployeeAffiliatesInternalController,
    EmployerBookingInternalController,
    EmployerAdminInternalController,
    DemoInternalController,
    EmployerInvitesController,
    EmployerEmployeeAffiliateInvitesController,
    EmployerEmployeeAffiliateMembersController,
  ],
  providers: [
    EmployersService,
    EmployerInvitesService,
    EmployerEmployeeAffiliateInvitesService,
    EmployerEmployeeAffiliateMembersService,
    AuthClientService,
    CommunicationClientService,
    RabbitmqService,
    AuthEventsConsumer,
    InternalServiceGuard,
    CiiuCatalogService,
  ],
})
export class EmployersModule {}
