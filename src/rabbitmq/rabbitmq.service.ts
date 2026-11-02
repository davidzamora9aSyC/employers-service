import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Channel, Connection, connect } from 'amqplib';
import { randomUUID } from 'node:crypto';

export type EmployerEventType =
  | 'EmployerProfileCompleted'
  | 'EmployerMemberActivated'
  | 'EmployerEmployeeAffiliateInviteSendRequested'
  | 'EmployerEmployeeAffiliateMemberActivated';

@Injectable()
export class RabbitmqService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitmqService.name);
  private connection: Connection | null = null;
  private channel: Channel | null = null;
  private rabbitUrl: string | null = null;
  private exchange = 'employers.events';
  private isShuttingDown = false;
  private isConnecting = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private readonly reconnectDelayMs = 5000;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit() {
    this.rabbitUrl = this.config.get<string>('RABBITMQ_URL') ?? null;
    this.exchange =
      this.config.get<string>('RABBITMQ_EXCHANGE_EMPLOYERS') ??
      'employers.events';
    if (!this.rabbitUrl) {
      this.logger.warn('RABBITMQ_URL no configurado, eventos deshabilitados');
      return;
    }
    await this.connectWithRetry();
  }

  async onModuleDestroy() {
    this.isShuttingDown = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    await this.cleanupConnection();
  }

  private async connectWithRetry() {
    if (!this.rabbitUrl || this.isShuttingDown || this.isConnecting) return;

    this.isConnecting = true;
    try {
      await this.cleanupConnection();
      this.connection = await connect(this.rabbitUrl);
      this.channel = await this.connection.createChannel();
      await this.channel.assertExchange(this.exchange, 'topic', { durable: true });

      this.connection.on('close', () => {
        if (this.isShuttingDown) return;
        this.logger.warn('Conexion RabbitMQ cerrada, reintentando...');
        this.scheduleReconnect();
      });
      this.connection.on('error', (error) => {
        if (this.isShuttingDown) return;
        this.logger.error('Error de conexion RabbitMQ', error as Error);
      });
      this.channel.on('close', () => {
        if (this.isShuttingDown) return;
        this.logger.warn('Canal RabbitMQ cerrado, reintentando...');
        this.channel = null;
        this.scheduleReconnect();
      });
      this.channel.on('error', (error) => {
        if (this.isShuttingDown) return;
        this.logger.error('Error de canal RabbitMQ', error as Error);
      });
    } catch (error) {
      this.logger.error('No se pudo conectar a RabbitMQ', error as Error);
      this.scheduleReconnect();
    } finally {
      this.isConnecting = false;
    }
  }

  private scheduleReconnect() {
    if (this.isShuttingDown || this.reconnectTimer) return;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connectWithRetry();
    }, this.reconnectDelayMs);
  }

  private async cleanupConnection() {
    this.channel?.removeAllListeners();
    this.connection?.removeAllListeners();
    await this.channel?.close().catch(() => undefined);
    await this.connection?.close().catch(() => undefined);
    this.channel = null;
    this.connection = null;
  }

  private async ensureChannel() {
    if (this.channel) return true;
    await this.connectWithRetry();
    return Boolean(this.channel);
  }

  async publishEmployerEvent(event: {
    type: EmployerEventType;
    routingKey: string;
    data: Record<string, unknown>;
    correlationId?: string;
  }): Promise<boolean> {
    const ready = await this.ensureChannel();
    if (!ready || !this.channel) {
      this.logger.warn(
        `RabbitMQ no disponible; evento no publicado (${event.routingKey})`,
      );
      return false;
    }
    const payload = {
      id: randomUUID(),
      type: event.type,
      version: 1,
      occurredAt: new Date().toISOString(),
      producer: 'employers-service',
      correlationId: event.correlationId,
      data: event.data,
    };
    const ok = this.channel.publish(
      this.exchange,
      event.routingKey,
      Buffer.from(JSON.stringify(payload)),
      { persistent: true, contentType: 'application/json' },
    );
    if (!ok) {
      this.logger.error(`RabbitMQ publish buffer lleno (${event.routingKey})`);
    }
    return ok;
  }
}
