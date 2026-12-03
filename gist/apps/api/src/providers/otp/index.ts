import type { Config } from '../../config';
import { MockOtpProvider } from './mock';
import type { OtpProvider } from './types';
export type { OtpProvider };

export function createOtpProvider(config: Config, log?: (m: string) => void): OtpProvider {
  switch (config.OTP_PROVIDER) {
    case 'mock':
      return new MockOtpProvider(log);
  }
}
