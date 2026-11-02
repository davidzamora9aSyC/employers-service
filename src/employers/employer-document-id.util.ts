import { BadRequestException } from '@nestjs/common';

export const MIN_EMPLOYER_DOCUMENT_ID_LENGTH = 5;
export const MAX_EMPLOYER_DOCUMENT_ID_LENGTH = 20;

/** Cédula/documento: solo dígitos; vacío → null. */
export const normalizeEmployerDocumentId = (value?: string | null): string | null => {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits || null;
};

/** Obligatoria al crear invitación / afiliar empleado. */
export const requireEmployerDocumentId = (value?: string | null): string => {
  const normalized = normalizeEmployerDocumentId(value);
  if (!normalized) {
    throw new BadRequestException('La cédula es obligatoria');
  }
  if (normalized.length < MIN_EMPLOYER_DOCUMENT_ID_LENGTH) {
    throw new BadRequestException('La cédula debe tener al menos 5 dígitos');
  }
  if (normalized.length > MAX_EMPLOYER_DOCUMENT_ID_LENGTH) {
    throw new BadRequestException('La cédula es demasiado larga');
  }
  return normalized;
};
