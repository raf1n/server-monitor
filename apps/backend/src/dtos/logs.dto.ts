import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsString, MaxLength, ValidateNested } from 'class-validator';
import type { LogLine, LogReply, LogRequest } from '@server-monitor/shared';

export class LogRequestDto implements LogRequest {
  @IsIn(['pm2', 'docker'])
  source!: LogRequest['source'];

  @IsString()
  @MaxLength(300)
  id!: string;
}

class LogLineDto implements LogLine {
  @IsIn(['out', 'err'])
  stream!: LogLine['stream'];

  @IsString()
  @MaxLength(2000)
  text!: string;
}

/** What an agent sends. */
export class LogReplyDto extends LogRequestDto implements LogReply {
  @IsString()
  @MaxLength(300)
  serverId!: string;

  @IsIn(['ok', 'not_allowed', 'not_found', 'error'])
  status!: LogReply['status'];

  @IsArray()
  @ArrayMaxSize(400)
  @ValidateNested({ each: true })
  @Type(() => LogLineDto)
  lines!: LogLineDto[];
}
