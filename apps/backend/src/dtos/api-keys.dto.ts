import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreateApiKeyDto {
  // Also ends up inside the install command, so nothing a shell could act on.
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/, {
    message: 'Server ID is required: letters, numbers, dots, dashes and underscores only',
  })
  serverId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  label?: string;
}
