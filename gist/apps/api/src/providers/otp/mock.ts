import type { OtpProvider } from './types';

export const MOCK_OTP_CODE = '123456';

/** Dev/test only: the code is always 123456 and is printed to the API console. */
export class MockOtpProvider implements OtpProvider {
  readonly name = 'mock';
  constructor(private log: (msg: string) => void = console.log) {}
  async send(phone: string) {
    this.log(`[mock-otp] code for ${phone} is ${MOCK_OTP_CODE}`);
    return { code: MOCK_OTP_CODE };
  }
}
