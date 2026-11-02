import { IsString, IsUUID } from 'class-validator';

export class FounderFinalizeDto {
  @IsUUID()
  employerId!: string;

  @IsUUID()
  authUserId!: string;
}
