import { IsString, MinLength, IsOptional, IsNumber, Max, Min } from 'class-validator';

export class IngestDataDto {
  @IsString()
  @MinLength(1)
  serverId!: string;

  @IsOptional()
  @IsString()
  host?: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsNumber()
  intervalMs?: number;

  @IsOptional()
  @IsString()
  version?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  cpu?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  memory?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  memoryUsed?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  memoryTotal?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  disk?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  diskUsed?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  diskTotal?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  networkIn?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  networkOut?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  activeProcesses?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  uptime?: number;

  @IsOptional()
  @IsNumber()
  timestamp?: number;
}
