import { IsUUID } from 'class-validator';

export class FounderRollbackDto {
  @IsUUID()
  employerId!: string;
}
