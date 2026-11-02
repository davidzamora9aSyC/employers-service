import { IsNotEmpty, IsString } from 'class-validator';

export class EmployerInviteTokenDto {
  @IsString()
  @IsNotEmpty()
  token!: string;
}

