const trimBase = (value: string) => value.trim().replace(/\/$/, '');

export function resolvePublicApiBaseUrl(): string {
  const raw =
    process.env.PUBLIC_API_BASE_URL ??
    process.env.API_PUBLIC_BASE_URL ??
    'https://api.meudoc.co';
  return trimBase(raw);
}

export function resolveEmployeeAffiliateInvitePublicBaseUrl(): string {
  const raw =
    process.env.EMPLOYER_EMPLOYEE_AFFILIATE_INVITE_PUBLIC_BASE_URL ??
    process.env.EMPLOYER_INVITE_PUBLIC_BASE_URL ??
    process.env.PUBLIC_APP_BASE_URL ??
    '';
  return trimBase(raw);
}

export function buildEmployeeAffiliateInviteUrl(token: string): string {
  const base = resolveEmployeeAffiliateInvitePublicBaseUrl();
  const path = `/empresa/invitacion?token=${encodeURIComponent(token)}`;
  return base ? `${base}${path}` : path;
}

/** Sufijo para botón URL dinámico de Meta (base fija en la plantilla, ej. https://meudoc.co/{{1}}). */
export function buildEmployeeAffiliateInviteWhatsappButtonPath(token: string): string {
  return `empresa/invitacion?token=${encodeURIComponent(token)}`;
}

export function resolveEmployerMemberInvitePublicBaseUrl(): string {
  const raw =
    process.env.EMPLOYER_MEMBER_INVITE_PUBLIC_BASE_URL ??
    process.env.EMPLOYER_INVITE_PUBLIC_BASE_URL ??
    process.env.PUBLIC_APP_BASE_URL ??
    '';
  return trimBase(raw);
}

export function buildEmployerMemberInviteUrl(token: string): string {
  const base = resolveEmployerMemberInvitePublicBaseUrl();
  const path = `/empresa/invitacion-equipo?token=${encodeURIComponent(token)}`;
  return base ? `${base}${path}` : path;
}

export function buildEmployerMemberInviteWhatsappButtonPath(token: string): string {
  return `empresa/invitacion-equipo?token=${encodeURIComponent(token)}`;
}

export function buildWelcomeTemplateMediaPublicUrl(
  role: 'EMPLOYER_ADMIN_INVITE' | 'EMPLOYER_EMPLOYEE_AFFILIATE_INVITE',
): string {
  const apiBase = resolvePublicApiBaseUrl();
  return `${apiBase}/communicationms/public/welcome-media/${role.toLowerCase()}/content`;
}
