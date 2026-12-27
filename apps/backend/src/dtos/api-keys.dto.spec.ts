import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateApiKeyDto } from './api-keys.dto';

const isValid = (body: object) => validateSync(plainToInstance(CreateApiKeyDto, body)).length === 0;

describe('CreateApiKeyDto', () => {
  it('accepts normal server IDs', () => {
    expect(isValid({ serverId: 'srv-web_01.example', label: 'Web' })).toBe(true);
  });

  it.each([undefined, '', ' ', "a'; reboot", '--help', 'a\n', 5, 'x'.repeat(101)])(
    'refuses %j',
    (serverId) => expect(isValid({ serverId })).toBe(false),
  );
});
