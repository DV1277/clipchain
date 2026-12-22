// How sign-in codes reach people. The provider is the owner's choice: pass an
// object with this shape to createApp as `emailSender`. Without one, email
// sign-in is off in production, and printed to the server console elsewhere.
interface EmailSender {
  sendCode(email: string, code: string): Promise<void>;
}

// Development only. The address is left out on purpose.
const consoleSender: EmailSender = {
  async sendCode(email, code) {
    console.log(`[auth] development sign-in code: ${code}`);
  },
};

function chooseSender(env: string, given?: EmailSender | null): EmailSender | null {
  if (given !== undefined) return given;
  return env === 'production' ? null : consoleSender;
}

export { chooseSender, consoleSender };
export type { EmailSender };
