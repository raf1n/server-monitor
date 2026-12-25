import { IsIn, IsOptional, IsString, IsNumberString } from 'class-validator';

export class ListNotificationsQuery {
  @IsOptional()
  @IsString()
  serverId?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsNumberString()
  limit?: string;

  @IsOptional()
  @IsNumberString()
  offset?: string;
}

export class TestNotificationDto {
  @IsIn(['email', 'webhook', 'discord', 'telegram'])
  type!: string;

  @IsOptional()
  @IsString()
  destination?: string;

  @IsOptional()
  @IsString()
  botToken?: string;

  @IsOptional()
  @IsString()
  serverId?: string;
}
