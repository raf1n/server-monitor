import { IsUrl, MaxLength } from 'class-validator';

export class AddSiteCheckDto {
  @MaxLength(500)
  @IsUrl(
    {
      protocols: ['http', 'https'],
      require_protocol: true,
      require_tld: false,
      // The address appears in alerts, so it must not hold a password.
      disallow_auth: true,
    },
    { message: 'Enter a full address, such as https://example.com' },
  )
  url!: string;
}
