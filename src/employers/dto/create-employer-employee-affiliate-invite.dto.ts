import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { MAX_EMPLOYER_DOCUMENT_ID_LENGTH, MIN_EMPLOYER_DOCUMENT_ID_LENGTH } from '../employer-document-id.util';

export class CreateEmployerEmployeeAffiliateInviteDto {
  @IsString()
  @MaxLength(120)
  firstName!: string;

  @IsString()
  @MaxLength(120)
  lastName!: string;

  @IsString()
  @MinLength(MIN_EMPLOYER_DOCUMENT_ID_LENGTH)
  @MaxLength(MAX_EMPLOYER_DOCUMENT_ID_LENGTH)
  documentId!: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phoneE164?: string;
}
