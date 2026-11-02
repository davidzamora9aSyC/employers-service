import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Expected auth-service-salud internal endpoints (x-internal-service-token):
 *
 * POST {base}/auth/internal/employer-member/verify-or-create
 *   Body: { email, password, firstName, lastName, phoneNumber?, employerId, productRole }
 *   Response: { authUserId: string, created?: boolean }
 *
 * POST {base}/auth/internal/patient/verify-or-create
 *   Body: { email, password, firstName, lastName, phoneNumber? }
 *   Response: { authUserId: string, patientId: string }
 *
 * POST {base}/auth/internal/employer-member/link
 *   Body: { authUserId, employerId, productRole, email, firstName?, lastName?, phoneNumber? }
 *   Response: { authUserId: string }
 */
@Injectable()
export class AuthClientService {
  private readonly logger = new Logger(AuthClientService.name);

  constructor(private readonly config: ConfigService) {}

  async verifyOrCreateEmployerMember(params: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    phoneNumber?: string;
    employerId: string;
    productRole: string;
  }): Promise<{ authUserId: string }> {
    return this.postInternal('/auth/internal/employer-member/verify-or-create', params);
  }

  async verifyOrCreatePatient(params: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    phoneNumber?: string;
  }): Promise<{ authUserId: string; patientId: string }> {
    return this.postInternal('/auth/internal/patient/verify-or-create', params);
  }

  async accountExistsByEmail(email: string): Promise<{ exists: boolean }> {
    return this.postInternal('/auth/internal/accounts/email-exists', { email });
  }

  async linkPatientForAffiliateInvite(params: {
    email: string;
    firstName: string;
    lastName: string;
    phoneNumber?: string;
  }): Promise<{ authUserId: string; patientId: string }> {
    return this.postInternal('/auth/internal/patient/link-affiliate-invite', params);
  }

  async grantEmployerAccess(params: {
    accountId: string;
    employerId: string;
    productRole: string;
  }): Promise<{ accountId: string; employerId: string; productRole: string }> {
    return this.postInternal('/auth/internal/employer-access/grant', params);
  }

  private async postInternal<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const base = this.resolveAuthBaseUrl();
    const token = this.config.get<string>('INTERNAL_SERVICE_TOKEN') ?? '';
    const response = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-internal-service-token': token,
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const rawText = await response.text().catch(() => '');
      this.logger.warn(`Auth internal ${path} failed: ${response.status} ${rawText}`);

      let message = rawText;
      try {
        const json = JSON.parse(rawText) as { message?: unknown };
        const m = json?.message;
        if (typeof m === 'string') message = m;
        else if (Array.isArray(m) && m.length) message = String(m[0]);
      } catch {
        // keep raw text
      }

      if (response.status === 404) {
        throw new BadRequestException(message || 'Cuenta no encontrada');
      }
      if (response.status === 400 || response.status === 422) {
        throw new BadRequestException(message || 'Solicitud inválida');
      }
      if (response.status === 409) {
        throw new ConflictException(message || 'Conflicto al crear cuenta');
      }
      if (response.status === 401 || response.status === 403) {
        throw new UnauthorizedException(message || 'Credenciales inválidas');
      }
      throw new BadGatewayException(
        message || 'No se pudo completar el registro en autenticación',
      );
    }
    return (await response.json()) as T;
  }

  private resolveAuthBaseUrl(): string {
    const raw =
      this.config.get<string>('AUTH_INTERNAL_BASE_URL') ??
      'http://auth-service:3000/authms';
    const normalized = raw.replace(/\/$/, '');
    return normalized;
  }
}
