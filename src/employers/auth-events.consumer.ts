import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Channel, Connection, ConsumeMessage, connect } from 'amqplib';
import { EmployersService } from './employers.service';

const queueAssertOptions = (queue: string) => ({
  durable: true,
  arguments: {
    'x-dead-letter-exchange': 'deadletter',
    'x-dead-letter-routing-key': `${queue}.dlq`,
  },
});

const amqpErrorCode = (error: unknown) =>
  error && typeof error === 'object' && 'code' in error
    ? (error as { code?: number }).code
    : undefined;

@Injectable()
export class AuthEventsConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuthEventsConsumer.name);
  private connection: Connection | null = null;
  private channel: Channel | null = null;
  private rabbitUrl: string | null = null;
  private queue = 'employers.q.auth';
  private exchange = 'auth.events';
  private isShuttingDown = false;
  private isConnecting = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private readonly reconnectDelayMs = 5000;

  constructor(
    private readonly config: ConfigService,
    private readonly employersService: EmployersService,
  ) {}

  async onModuleInit() {
    this.rabbitUrl = this.config.get<string>('RABBITMQ_URL') ?? null;
    if (!this.rabbitUrl) {
      this.logger.warn('RABBITMQ_URL no configurado, consumer auth deshabilitado');
      return;
    }
    this.queue =
      this.config.get<string>('RABBITMQ_QUEUE_EMPLOYERS_AUTH') ??
      'employers.q.auth';
    this.exchange = this.config.get<string>('RABBITMQ_EXCHANGE_AUTH') ?? 'auth.events';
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
      const channel = this.channel;
      await channel.assertExchange(this.exchange, 'topic', { durable: true });
      await this.assertQueueForConsume(this.queue);
      await channel.bindQueue(this.queue, this.exchange, 'auth.user_registered');
      await channel.bindQueue(this.queue, this.exchange, 'auth.employer_member_linked');
      await channel.prefetch(5);
      await channel.consume(this.queue, (msg) => this.handleMessage(msg, channel), {
        noAck: false,
      });

      this.connection.on('close', () => {
        if (this.isShuttingDown) return;
        this.logger.warn('Conexion RabbitMQ cerrada, reintentando...');
        this.scheduleReconnect();
      });
      this.connection.on('error', (error) => {
        if (this.isShuttingDown) return;
        this.logger.error('Error de conexion RabbitMQ', error as Error);
      });
      channel.on('close', () => {
        if (this.isShuttingDown) return;
        this.logger.warn('Canal RabbitMQ cerrado, reintentando...');
        this.channel = null;
        this.scheduleReconnect();
      });
      channel.on('error', (error) => {
        if (this.isShuttingDown) return;
        this.logger.error('Error de canal RabbitMQ', error as Error);
      });

      this.logger.log(`Escuchando ${this.queue}`);
    } catch (error) {
      this.logger.error('No se pudo conectar a RabbitMQ', error as Error);
      this.scheduleReconnect();
    } finally {
      this.isConnecting = false;
    }
  }

  private async assertQueueForConsume(queue: string) {
    if (!this.connection || !this.channel) return;

    const checkChannel = await this.connection.createChannel();
    try {
      await checkChannel.checkQueue(queue);
      return;
    } catch (error) {
      if (amqpErrorCode(error) !== 404) throw error;
    } finally {
      await checkChannel.close().catch(() => undefined);
    }

    await this.channel.assertQueue(queue, queueAssertOptions(queue));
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

  private async handleMessage(msg: ConsumeMessage | null, channel: Channel) {
    if (!msg) {
      return;
    }

    try {
      const payload = JSON.parse(msg.content.toString()) as {
        type?: string;
        data?: Record<string, unknown>;
      };

      if (payload.type === 'AuthUserRegistered') {
        const role = String(payload.data?.role ?? '').toUpperCase();
        if (role !== 'EMPLOYER') {
          channel.ack(msg);
          return;
        }

        const employerId = String(payload.data?.employerId ?? '');
        const authUserId = String(payload.data?.authUserId ?? '');
        if (!employerId || !authUserId) {
          channel.ack(msg);
          return;
        }

        const displayName = String(payload.data?.companyName ?? '').trim() || 'Empresa';
        const taxId = payload.data?.taxId ? String(payload.data.taxId).trim() : undefined;
        const phoneNumber = payload.data?.phoneNumber
          ? String(payload.data.phoneNumber).trim()
          : undefined;
        const email = payload.data?.email
          ? String(payload.data.email).trim().toLowerCase()
          : undefined;

        await this.employersService.upsertFromAuthRegistration({
          id: employerId,
          authUserId,
          displayName,
          taxId,
          phoneNumber,
          email,
          firstName: payload.data?.firstName ? String(payload.data.firstName) : undefined,
          lastName: payload.data?.lastName ? String(payload.data.lastName) : undefined,
        });
        channel.ack(msg);
        return;
      }

      if (payload.type === 'EmployerMemberLinked') {
        const employerId = String(payload.data?.employerId ?? '');
        const authUserId = String(payload.data?.authUserId ?? '');
        const productRole = String(payload.data?.productRole ?? 'EMPLOYER_BILLING').trim();
        if (!employerId || !authUserId) {
          channel.ack(msg);
          return;
        }
        await this.employersService.upsertMember({
          employerId,
          authUserId,
          productRole,
        });
        channel.ack(msg);
        return;
      }

      channel.ack(msg);
    } catch (error) {
      this.logger.error('Error procesando evento auth', error as Error);
      channel.ack(msg);
    }
  }
}
