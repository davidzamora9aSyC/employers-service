import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';

@Injectable()
export class InternalServiceGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const token = req.headers['x-internal-service-token'];
    const expected = this.config.get<string>('INTERNAL_SERVICE_TOKEN');
    if (!expected || typeof token !== 'string' || token !== expected) {
      throw new UnauthorizedException('Token de servicio interno invalido');
    }
    return true;
  }
}
