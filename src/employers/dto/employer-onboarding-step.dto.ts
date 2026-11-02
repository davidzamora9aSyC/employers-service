import { EmployerOnboardingStep } from '@prisma/client';
import { IsEnum } from 'class-validator';

export class EmployerOnboardingStepDto {
  @IsEnum(EmployerOnboardingStep)
  step!: EmployerOnboardingStep;
}

