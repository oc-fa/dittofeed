import { err, ok, Result } from "neverthrow";
import { createTransport } from "nodemailer";
import Mail from "nodemailer/lib/mailer";
import { Overwrite } from "utility-types";

import {
  EmailConfiguration,
  EmailProviderType,
  EmailSmtpSuccess,
  MessageSmtpFailure,
  SmtpSecret,
} from "../types";

export type SendSmtpMailParams = Overwrite<
  SmtpSecret,
  {
    host: string;
    port?: number;
  }
> &
  Overwrite<
    EmailConfiguration & {
      attachments?: Mail.Attachment[];
    },
    {
      cc?: string[];
      bcc?: string[];
    }
  >;

export async function sendMail({
  host,
  port,
  username,
  password,
  from,
  name,
  to,
  cc,
  bcc,
  subject,
  body,
  attachments,
  replyTo,
  headers,
}: SendSmtpMailParams): Promise<Result<EmailSmtpSuccess, MessageSmtpFailure>> {
  const transport = createTransport({
    host,
    port,
    auth:
      username && password
        ? {
            user: username,
            pass: password,
          }
        : undefined,
  });
  try {
    const formattedFrom = name ? { name, address: from } : from;
    const response = await transport.sendMail({
      from: formattedFrom,
      to,
      cc,
      bcc,
      subject,
      html: body,
      replyTo,
      headers,
      attachments,
    });

    return ok({
      type: EmailProviderType.Smtp,
      messageId: response.messageId,
    });
  } catch (e) {
    return err({
      type: EmailProviderType.Smtp,
      message: (e as Error).message,
    });
  }
}
