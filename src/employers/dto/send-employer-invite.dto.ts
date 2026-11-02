import { IsIn, IsOptional, IsString } from 'class-validator';

const inviteChannels = ['email', 'whatsapp'] as const;

export class SendEmployerInviteDto {
  @IsIn(inviteChannels)
  channel!: (typeof inviteChannels)[number];

  @IsOptional()
  @IsString()
  token?: string;

  @IsOptional()
  @IsString()
  overridePhoneE164?: string;
}
