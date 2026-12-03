/** Sends one-time codes. Swap the mock for an SMS vendor (Termii, Africa's Talking, ...) in production. */
export interface OtpProvider {
  readonly name: string;
  /** Returns the code to store. Real providers generate and send their own random code. */
  send(phone: string): Promise<{ code: string }>;
}
