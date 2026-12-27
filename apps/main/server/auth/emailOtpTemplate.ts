const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });

export interface EmailOtpMessageInput {
  fullName: string;
  email: string;
  code: string;
  expiresInMinutes: number;
}

export interface EmailOtpMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export function buildEmailOtpMessage({
  fullName,
  email,
  code,
  expiresInMinutes,
}: EmailOtpMessageInput): EmailOtpMessage {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = fullName.trim();
  const firstName = cleanName.split(/\s+/)[0] || 'Author';
  const formattedCode = `${code.slice(0, 3)} ${code.slice(3, 6)}`;
  const safeFirstName = escapeHtml(firstName);
  const safeCode = escapeHtml(formattedCode);
  const safeMinutes = escapeHtml(String(expiresInMinutes));

  const subject = `Your Astralink verification code: ${code}`;
  const text = [
    `Hi ${firstName},`,
    '',
    'Use the verification code below to finish creating your Astralink Publishing account:',
    '',
    `  ${formattedCode}`,
    '',
    `This code expires in ${expiresInMinutes} minutes. Do not share it with anyone.`,
    '',
    'If you did not request this code, you can safely ignore this email.',
    '',
    'Astralink Publishing',
    'Jaipur, Rajasthan, India',
  ].join('\n');

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#FAF9F5;color:#14213D;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#FAF9F5;padding:40px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background-color:#FFFFFF;border:1px solid #E6E1D8;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="background-color:#14213D;padding:22px 32px;text-align:left;">
                <span style="font-family:Georgia,'Times New Roman',serif;font-size:20px;font-weight:600;letter-spacing:0.01em;color:#FFFFFF;">Astralink Publishing</span>
              </td>
            </tr>
            <tr>
              <td style="padding:32px 32px 28px 32px;">
                <p style="margin:0 0 12px 0;font-size:15px;line-height:1.5;color:#14213D;">Hi ${safeFirstName},</p>
                <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#475569;">Use this 6-digit verification code to confirm your email address and create your author account.</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 24px 0;">
                  <tr>
                    <td align="center" style="background-color:#F5F2EB;border:1px solid #E6E1D8;border-radius:12px;padding:20px 16px;">
                      <span style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:32px;font-weight:700;letter-spacing:0.28em;color:#14213D;display:inline-block;padding-left:0.28em;">${safeCode}</span>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 10px 0;font-size:14px;line-height:1.55;color:#14213D;">This code expires in <strong>${safeMinutes} minutes</strong>.</p>
                <p style="margin:0;font-size:13px;line-height:1.55;color:#64748B;">For your security, never share this code with anyone. If you did not try to create an Astralink account, you can safely ignore this email.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px;background-color:#FAF9F5;border-top:1px solid #E6E1D8;text-align:left;">
                <p style="margin:0;font-size:12px;line-height:1.5;color:#64748B;">Astralink Publishing &middot; Jaipur, Rajasthan, India</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { to: cleanEmail, subject, text, html };
}
