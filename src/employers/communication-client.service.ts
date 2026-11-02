import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class CommunicationClientService {
  private readonly logger = new Logger(CommunicationClientService.name);

  constructor(private readonly config: ConfigService) {}

  async sendEmail(params: { to: string; subject: string; html?: string; text?: string; templateKey?: string; metadata?: Record<string, unknown> }) {
    return this.post('/email/messages', {
      to: params.to,
      subject: params.subject,
      html: params.html,
      text: params.text,
      templateKey: params.templateKey,
      metadata: params.metadata,
    });
  }

  async sendWhatsappTemplate(params: {
    toE164: string;
    templateCode: string;
    metaTemplateName: string;
    metaLanguageCode?: string;
    metaBodyParams?: string[];
    metaHeaderMediaKey?: string;
    metaButtonUrlParam?: string;
    metaButtonUrlParams?: string[];
    metaButtonUrlParamIndex?: string;
    idempotencyKey?: string;
  }) {
    return this.post('/internal/whatsapp/send-template', {
      to_e164: params.toE164,
      template_code: params.templateCode,
      meta_template_name: params.metaTemplateName,
      meta_language_code: params.metaLanguageCode,
      meta_body_params: params.metaBodyParams,
      meta_header_media_key: params.metaHeaderMediaKey,
      meta_button_url_param: params.metaButtonUrlParam,
      meta_button_url_params: params.metaButtonUrlParams,
      meta_button_url_param_index: params.metaButtonUrlParamIndex,
      idempotency_key: params.idempotencyKey,
    });
  }

  private resolveBaseUrl(): string {
    const raw =
      this.config.get<string>('COMMUNICATION_INTERNAL_BASE_URL') ??
      'http://communication-service:3006/communicationms';
    return raw.replace(/\/$/, '');
  }

  private async post(path: string, body: Record<string, unknown>) {
    const base = this.resolveBaseUrl();
    const url = `${base}${path.startsWith('/') ? '' : '/'}${path}`;

    // Communication-service does not currently enforce internal auth headers.
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      this.logger.warn(`Communication ${path} failed: ${response.status} ${text}`);
      if (response.status === 404) {
        throw new ServiceUnavailableException('Canal de comunicación no disponible');
      }
      throw new BadGatewayException('No fue posible enviar la notificación');
    }

    return response.json().catch(() => ({}));
  }
}
