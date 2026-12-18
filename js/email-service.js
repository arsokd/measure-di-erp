/**
 * Measure DI - Universal Email Dispatch Service
 * Every client-facing email - Service Tickets, Quotations, Invoices -
 * sends from the employee's own real @measuredi.com Gmail mailbox first
 * (native two-way thread continuity via Google Workspace domain-wide
 * delegation), falling back to Brevo only if that specific send fails
 * for any reason, so the client still receives it either way.
 */

(function () {
  /**
   * Turns whatever was typed in a To/CC/BCC box into a clean
   * "a@x.com, b@y.com" list: accepts commas, semicolons, spaces or new
   * lines as separators and "Name <a@x.com>" forms, drops duplicates and
   * anything that isn't a real email address (Brevo refuses the WHOLE
   * email with "email is not valid in cc" if even one entry is bad).
   */
  const EMAIL_RE = /^[A-Za-z0-9!#$%&'*+\/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+\/=?^_`{|}~-]+)*@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
  function cleanEmailList(value) {
    const list = Array.isArray(value) ? value.map(v => (v && v.email) || v) : [value];
    const seen = new Set();
    const out = [];
    const dropped = [];
    list.forEach(item => {
      String(item || '').split(/[,;\s]+/).forEach(part => {
        let em = part.trim().replace(/^[<"'(]+|[>"'),.]+$/g, '');
        if (!em) return;
        if (!EMAIL_RE.test(em)) { dropped.push(part.trim()); return; }
        const key = em.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        out.push(em);
      });
    });
    if (dropped.length) console.warn('[Mailer] Left out invalid address(es):', dropped);
    return out.join(', ');
  }
  /**
   * Core function to dispatch email. Always routes through the server-side
   * Netlify function (/.netlify/functions/send-email) — the Brevo API key
   * lives only in that function's environment variables, never in the
   * browser, and the function requires the caller to be signed in.
   */
  async function sendEmail(options) {
    const {
      to,
      toName = '',
      subject,
      textContent = '',
      htmlContent = '',
      attachments = [],
      companyId = ''
    } = options;
    const cc = cleanEmailList(options.cc);
    const bcc = cleanEmailList(options.bcc);

    if (!to) {
      throw new Error('Recipient email (to) is required.');
    }

    if (!subject) {
      throw new Error('Subject is required.');
    }

    const payloadHtml = htmlContent || generateDefaultHtml(subject, textContent, companyId);

    let idToken = null;
    try {
      const currentUser = (typeof firebase !== 'undefined' && firebase.auth) ? firebase.auth().currentUser : null;
      if (currentUser) {
        idToken = await currentUser.getIdToken();
      }
    } catch (tokenErr) {
      console.warn('[Mailer] Could not get ID token:', tokenErr);
    }

    if (!idToken) {
      throw new Error('You must be signed in to send email.');
    }

    try {
      const proxyRes = await fetch('/.netlify/functions/send-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + idToken
        },
        body: JSON.stringify({
          to,
          toName,
          cc,
          bcc,
          subject,
          textContent,
          htmlContent: payloadHtml,
          attachment: attachments
        })
      });

      const proxyData = await proxyRes.json();
      if (proxyRes.ok && proxyData.success) {
        logCommunicationEvent(options, proxyData);
        return proxyData;
      } else {
        throw new Error(proxyData.error || 'Email service could not send this message.');
      }
    } catch (proxyErr) {
      console.error('[Mailer Error]', proxyErr);
      throw new Error(proxyErr.message || 'Could not connect to email delivery service.');
    }
  }

  function logCommunicationEvent(options, result) {
    try {
      if (window.RevOpsStore && typeof window.RevOpsStore.addItem === 'function') {
        window.RevOpsStore.addItem('communicationLogs', {
          type: 'email',
          channel: result.channel || 'brevo',
          to: options.to,
          cc: options.cc || '',
          subject: options.subject,
          status: 'Delivered',
          messageId: result.messageId || '',
          threadId: result.threadId || '',
          sentAt: new Date().toISOString(),
          sentBy: localStorage.getItem('userName') || 'System'
        });
      }
    } catch (e) {
      console.warn('Could not log communication event:', e);
    }
  }

  /**
   * Sends as the signed-in employee's own real Gmail mailbox, via Google
   * Workspace domain-wide delegation (see netlify/functions/send-gmail.js)
   * - the message lands in their actual Sent folder and threads natively
   * with the client's replies. Only works for @measuredi.com mailboxes.
   */
  async function sendEmailViaGmail(options) {
    const cc = cleanEmailList(options.cc);
    const {
      to,
      subject,
      textContent = '',
      htmlContent = '',
      threadId = '',
      inReplyTo = '',
      references = '',
      attachments = [],
      companyId = '',
      // The email account that owns `threadId` (recorded from a previous
      // send). Gmail thread IDs only exist inside the mailbox that created
      // them - reusing one from a different real Gmail account 404s with
      // "Requested entity was not found." So if the account sending *this*
      // message isn't the same one that owns the thread, we fall back to
      // starting a fresh thread instead of erroring.
      expectedMailboxOwner = ''
    } = options;

    if (!to) throw new Error('Recipient email (to) is required.');
    if (!subject) throw new Error('Subject is required.');

    const payloadHtml = htmlContent || generateDefaultHtml(subject, textContent, companyId);

    const currentUser = (typeof firebase !== 'undefined' && firebase.auth) ? firebase.auth().currentUser : null;
    if (!currentUser) throw new Error('You must be signed in to send email.');
    const idToken = await currentUser.getIdToken();

    const sameMailbox = !expectedMailboxOwner ||
      (currentUser.email && currentUser.email.toLowerCase() === expectedMailboxOwner.toLowerCase());
    const effectiveThreadId = sameMailbox ? threadId : '';
    const effectiveInReplyTo = sameMailbox ? inReplyTo : '';
    const effectiveReferences = sameMailbox ? references : '';

    const res = await fetch('/.netlify/functions/send-gmail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
      body: JSON.stringify({
        to,
        cc,
        subject,
        htmlContent: payloadHtml,
        senderName: localStorage.getItem('userName') || '',
        threadId: effectiveThreadId,
        inReplyTo: effectiveInReplyTo,
        references: effectiveReferences,
        attachments
      })
    });

    const data = await res.json();
    if (res.ok && data.success) {
      const result = Object.assign({}, data, { channel: 'gmail' });
      logCommunicationEvent(options, result);
      return result;
    }
    const err = new Error(data.error || 'Gmail send failed.');
    err.notOnWorkspaceDomain = !!data.notOnWorkspaceDomain;
    throw err;
  }

  /**
   * Tries the real-Gmail send path first (native two-way thread
   * continuity via the sender's own @measuredi.com Workspace mailbox).
   * If that fails for ANY reason - not on Workspace yet, an expired
   * credential, a transient Google API error, a send quota, anything -
   * falls back to Brevo so the client still receives the email rather
   * than getting nothing. This is a deliberate safety net, not a
   * silent failure: the fallback reason is kept on the result so it's
   * still visible (communication log, console) for someone to notice
   * and fix the underlying Gmail issue.
   */
  async function sendViaGmailWithFallback(options) {
    try {
      return await sendEmailViaGmail(options);
    } catch (gmailErr) {
      console.warn('[Mailer] Gmail send failed, falling back to Brevo:', gmailErr.message);
      let result;
      try {
        result = await sendEmail(options);
      } catch (brevoErr) {
        // Both routes failed: say why for EACH (owner 2026-12-15 - only the
        // Brevo reason used to show, the Gmail reason was hidden in F12).
        const both = new Error(
          '1) Gmail (your own mailbox): ' + (gmailErr && gmailErr.message || gmailErr) +
          '\n\n2) Backup sender (Brevo): ' + (brevoErr && brevoErr.message || brevoErr));
        both.gmailError = gmailErr;
        both.brevoError = brevoErr;
        throw both;
      }
      return Object.assign({}, result, { channel: 'brevo', fallbackReason: gmailErr.message });
    }
  }

  function generateDefaultHtml(subject, textContent, companyId) {
    var lh = resolveCompany({ companyId: companyId });
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #1e293b; margin: 0; padding: 24px; }
          .container { max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
          .header { background: #831843; padding: 24px; text-align: left; color: #ffffff; }
          .header h1 { margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.5px; }
          .header p { margin: 4px 0 0 0; font-size: 12px; opacity: 0.85; }
          .content { padding: 28px 24px; font-size: 14px; line-height: 1.6; }
          .footer { background: #f1f5f9; padding: 18px 24px; font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>${escapeHtml(lh.name)}</h1>
            <p>Customer Support & Revenue Operations</p>
          </div>
          <div class="content">
            <h2 style="font-size: 16px; color: #0f172a; margin-top: 0;">${escapeHtml(subject)}</h2>
            <div style="white-space: pre-wrap; font-size: 14px; color: #334155;">${escapeHtml(textContent)}</div>
          </div>
          <div class="footer">
            <p style="margin: 0 0 4px 0;"><strong>${escapeHtml(lh.name)}</strong></p>
            <p style="margin: 0;">${letterheadContactLine(lh)}</p>
          </div>
        </div>
      </body>
      </html>
    `;
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function formatINR(val) {
    var n = Number(val) || 0;
    return '₹' + n.toLocaleString('en-IN');
  }

  // Company letterhead (name, address, email, phone) for the email
  // header/footer - Measure DI or Aditya, whichever this ticket/quote/
  // invoice was raised under. Always read from
  // RevOpsStore.getCompanyLetterhead (owner's standing rule 2026-12-14:
  // no hard-coded company contacts). The actual sending account stays the
  // same for both companies; only the displayed identity changes.
  function resolveCompany(record) {
    var fallback = { name: 'Measure DI Technologies', address: '1st floor 12th Avenue, Corporate office, 20/1, Vaigai Colony, Mettuppalayam, Ashok Nagar, Chennai, Tamil Nadu 600083', email: 'murugan@measuredi.com', phone: '+91 89398 21707' };
    var lh = (window.RevOpsStore && typeof window.RevOpsStore.getCompanyLetterhead === 'function')
      ? window.RevOpsStore.getCompanyLetterhead(record && record.companyId) : fallback;
    lh = Object.assign({}, fallback, lh || {});
    lh.tradeName = lh.name;
    return lh;
  }

  function letterheadContactLine(lh) {
    return escapeHtml(lh.address) + '<br>Email: ' + escapeHtml(lh.email) + ' • Phone: ' + escapeHtml(lh.phone);
  }

  /**
   * Helper specifically formatted for Service Tickets
   */
  async function sendTicketEmail(ticket, customDetails = {}) {
    const company = resolveCompany(ticket);
    const to = customDetails.to || ticket.clientEmail || 'service@client.com';
    const cc = customDetails.cc || '';
    const subject = customDetails.subject || `[${company.name} Service] Ticket Registered: ${ticket.ticketNumber} - ${ticket.equipmentModel} (${ticket.equipmentSerial})`;

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #1e293b; margin: 0; padding: 20px; }
          .card { max-width: 640px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
          .hdr { background: linear-gradient(135deg, #831843, #500724); color: #ffffff; padding: 24px; }
          .badge { display: inline-block; padding: 4px 10px; background: rgba(255,255,255,0.2); border-radius: 20px; font-size: 11px; font-weight: bold; text-transform: uppercase; margin-bottom: 8px; }
          .body { padding: 24px; font-size: 14px; line-height: 1.6; color: #334155; }
          .info-table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; }
          .info-table td { padding: 8px 12px; border-bottom: 1px solid #f1f5f9; }
          .info-table td.label { font-weight: 600; color: #64748b; width: 38%; background: #f8fafc; }
          .info-table td.val { color: #0f172a; font-weight: 600; }
          .alert-box { background: #eff6ff; border-left: 4px solid #3b82f6; padding: 12px 16px; border-radius: 4px; margin: 18px 0; font-size: 13px; color: #1e40af; }
          .ftr { background: #f8fafc; padding: 20px 24px; font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="hdr">
            <span class="badge">Customer Service Desk</span>
            <h1 style="margin: 0; font-size: 22px; font-weight: 800;">Service Ticket Confirmation</h1>
            <p style="margin: 4px 0 0 0; opacity: 0.85; font-size: 13px;">Ticket Reference: <strong>${escapeHtml(ticket.ticketNumber)}</strong></p>
          </div>
          <div class="body">
            <p>Dear <strong>${escapeHtml(ticket.customerName || 'Valued Customer')}</strong> Team,</p>
            <p>Greetings from ${escapeHtml(company.tradeName || company.name)} Customer Support. Your service request has been officially registered in our system and assigned to a certified service engineer.</p>
            
            <table class="info-table">
              <tr>
                <td class="label">Ticket Number</td>
                <td class="val" style="color: #831843;">${escapeHtml(ticket.ticketNumber)}</td>
              </tr>
              <tr>
                <td class="label">Equipment Model</td>
                <td class="val">${escapeHtml(ticket.equipmentModel || 'Industrial Weigher')}</td>
              </tr>
              <tr>
                <td class="label">Serial Number</td>
                <td class="val" style="font-family: monospace;">${escapeHtml(ticket.equipmentSerial || 'N/A')}</td>
              </tr>
              <tr>
                <td class="label">Contract / Warranty</td>
                <td class="val">${escapeHtml(ticket.warrantyStatus || 'AMC Contract')}</td>
              </tr>
              <tr>
                <td class="label">Issue Reported</td>
                <td class="val">${escapeHtml(ticket.complaintCategory || 'General Maintenance')}</td>
              </tr>
              <tr>
                <td class="label">Severity / Priority</td>
                <td class="val"><span style="color: #b91c1c;">${escapeHtml(ticket.severity || 'High')}</span></td>
              </tr>
              <tr>
                <td class="label">Assigned Engineer</td>
                <td class="val">${escapeHtml(ticket.assignedToName || 'Priya Sharma')}</td>
              </tr>
              <tr>
                <td class="label">Target SLA Resolution</td>
                <td class="val" style="color: #0369a1;">${escapeHtml(ticket.targetSlaDate || 'Within 2 Days')}</td>
              </tr>
            </table>

            <div class="alert-box">
              <strong>Complaint Symptoms / Details:</strong><br>
              ${escapeHtml(ticket.complaintDescription || customDetails.body || 'Equipment reported for service inspection.')}
            </div>

            <p style="font-size: 13px;">Our service engineer will coordinate with your site plant engineers to resolve this issue in adherence to our agreed Service Level Agreement (SLA). If you have any urgent queries, reply directly to this email or call our service desk.</p>
          </div>
          <div class="ftr">
            <p style="margin: 0 0 4px 0;"><strong>${escapeHtml(company.tradeName || company.name)}</strong></p>
            <p style="margin: 0;">${letterheadContactLine(company)}</p>
          </div>
        </div>
      </body>
      </html>
    `;

    const attachments = customDetails.attachments || customDetails.attachment || ticket.attachments || [];

    return await sendViaGmailWithFallback({
      to,
      toName: ticket.customerName,
      cc,
      subject,
      textContent: customDetails.body || `Ticket ${ticket.ticketNumber} registered for ${ticket.customerName}. Assigned to ${ticket.assignedToName}. SLA: ${ticket.targetSlaDate}`,
      htmlContent,
      attachments,
      threadId: ticket.gmailThreadId || '',
      inReplyTo: customDetails.inReplyTo || '',
      references: customDetails.references || '',
      expectedMailboxOwner: ticket.gmailMailboxOwner || ''
    });
  }

  /**
   * Helper specifically formatted for Quotations
   */
  async function sendQuotationEmail(quote, customDetails = {}) {
    const company = resolveCompany(quote);
    const to = customDetails.to || quote.email || quote.clientEmail || 'client@example.com';
    // measuredichennai@gmail.com is always CC'd on every quotation email,
    // without exception — not something the sender can remove by editing
    // the CC field before dispatch.
    const MANDATORY_QUOTE_CC = 'measuredichennai@gmail.com';
    const requestedCc = (customDetails.cc || '').split(',').map(s => s.trim()).filter(Boolean);
    if (!requestedCc.some(em => em.toLowerCase() === MANDATORY_QUOTE_CC)) {
      requestedCc.push(MANDATORY_QUOTE_CC);
    }
    const cc = requestedCc.join(', ');
    const subject = customDetails.subject || `[${company.name} Quotation] Proposal: ${quote.quoteNumber} (Rev ${quote.revision || 1}) - ${quote.customerName}`;
    const attachments = customDetails.attachments || customDetails.attachment || quote.attachments || [];

    // Commercial detail (line items, pricing, discounts, GST, payment/delivery
    // terms) is deliberately left out of the email body - it lives only in
    // the attached PDF, so a forwarded or misdirected email doesn't expose
    // pricing on its own the way the body text used to.
    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #1e293b; margin: 0; padding: 20px; }
          .card { max-width: 680px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
          .hdr { background: linear-gradient(135deg, #831843, #500724); color: #ffffff; padding: 24px; }
          .body { padding: 24px; font-size: 14px; line-height: 1.6; color: #334155; }
          .ftr { background: #f8fafc; padding: 20px 24px; font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="hdr">
            <span style="display: inline-block; padding: 3px 8px; background: rgba(255,255,255,0.2); border-radius: 12px; font-size: 10px; font-weight: bold; text-transform: uppercase;">Commercial Proposal</span>
            <h1 style="margin: 4px 0 0 0; font-size: 22px; font-weight: 800;">Official Quotation</h1>
            <p style="margin: 2px 0 0 0; opacity: 0.85; font-size: 12px;">Ref: <strong>${escapeHtml(quote.quoteNumber)}</strong> (Ver ${quote.revision || 1}) • Valid till: ${quote.validTill || '30 Days'}</p>
          </div>
          <div class="body">
            <p>Dear <strong>${escapeHtml(quote.customerName || 'Valued Client')}</strong>,</p>
            <p>Thank you for your interest in ${escapeHtml(company.tradeName || company.name)}'s high-precision weighing, automation, and instrumentation solutions. Please find attached our official commercial quotation <strong>${escapeHtml(quote.quoteNumber)}</strong> (Version ${quote.revision || 1}), valid till ${quote.validTill || '30 Days'}.</p>

            <p style="font-size: 13px;">The attached PDF contains the complete line-item specifications, pricing, HSN tax breakdown, and commercial terms & conditions.</p>

            <p style="font-size: 13px;">To confirm this order or request technical clarifications, please reply to this email or contact your representative <strong>${escapeHtml(quote.employeeName || (company.name + ' Sales Team'))}</strong>.</p>
          </div>
          <div class="ftr">
            <p style="margin: 0 0 4px 0;"><strong>${escapeHtml(company.tradeName || company.name)}</strong></p>
            <p style="margin: 0;">${letterheadContactLine(company)}</p>
          </div>
        </div>
      </body>
      </html>
    `;

    return await sendViaGmailWithFallback({
      to,
      toName: quote.customerName,
      cc,
      subject,
      textContent: customDetails.body || `Quotation ${quote.quoteNumber} from ${company.name} - see attached PDF for full commercial details.`,
      htmlContent,
      attachments,
      threadId: quote.gmailThreadId || '',
      inReplyTo: customDetails.inReplyTo || '',
      references: customDetails.references || '',
      expectedMailboxOwner: quote.gmailMailboxOwner || ''
    });
  }

  /**
   * Helper specifically formatted for Invoices
   */
  async function sendInvoiceEmail(invoice, customDetails = {}) {
    const company = resolveCompany(invoice);
    const to = customDetails.to || invoice.customerEmail || 'accounts@client.com';
    const cc = customDetails.cc || '';
    const subject = customDetails.subject || `[${company.name} Invoice] Tax Invoice: ${invoice.invoiceNumber} - ${invoice.customerName}`;

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #1e293b; margin: 0; padding: 20px; }
          .card { max-width: 640px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
          .hdr { background: linear-gradient(135deg, #0f172a, #1e293b); color: #ffffff; padding: 24px; }
          .body { padding: 24px; font-size: 14px; line-height: 1.6; color: #334155; }
          .ftr { background: #f8fafc; padding: 20px 24px; font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="hdr">
            <span style="display: inline-block; padding: 3px 8px; background: #3b82f6; border-radius: 12px; font-size: 10px; font-weight: bold; text-transform: uppercase;">Official Tax Invoice</span>
            <h1 style="margin: 4px 0 0 0; font-size: 22px; font-weight: 800;">${escapeHtml(invoice.invoiceNumber)}</h1>
            <p style="margin: 2px 0 0 0; opacity: 0.85; font-size: 12px;">Invoice Date: ${invoice.invoiceDate || 'Today'} • Due Date: ${invoice.dueDate || 'Immediate'}</p>
          </div>
          <div class="body">
            <p>Dear <strong>${escapeHtml(invoice.customerName || 'Valued Client')}</strong> Accounts Team,</p>
            <p>Please find attached the official Tax Invoice from ${escapeHtml(company.tradeName || company.name)} for services/equipment rendered.</p>
            
            <div style="background: #f1f5f9; border-radius: 8px; padding: 16px; margin: 18px 0;">
              <table style="width: 100%; font-size: 13px;">
                <tr><td style="color: #64748b;">Invoice Reference:</td><td style="font-weight: bold;">${escapeHtml(invoice.invoiceNumber)}</td></tr>
                <tr><td style="color: #64748b;">Status:</td><td style="font-weight: bold; color: #059669;">${escapeHtml(invoice.status || 'Issued')}</td></tr>
              </table>
            </div>

            <p style="font-size: 13px;">The attached PDF contains the full line-item breakdown, applicable taxes, total amount payable, and our bank remittance details. Kindly confirm receipt and dispatch of payment advice referencing ${escapeHtml(invoice.invoiceNumber)}.</p>
          </div>
          <div class="ftr">
            <p style="margin: 0 0 4px 0;"><strong>${escapeHtml(company.tradeName || company.name)}</strong></p>
            <p style="margin: 0;">${letterheadContactLine(company)}</p>
          </div>
        </div>
      </body>
      </html>
    `;

    const attachments = customDetails.attachments || customDetails.attachment || invoice.attachments || [];

    return await sendViaGmailWithFallback({
      to,
      toName: invoice.customerName,
      cc,
      subject,
      textContent: customDetails.body || `Tax Invoice ${invoice.invoiceNumber} for ${formatINR(invoice.totalAmount)}`,
      htmlContent,
      attachments,
      threadId: invoice.gmailThreadId || '',
      inReplyTo: customDetails.inReplyTo || '',
      references: customDetails.references || '',
      expectedMailboxOwner: invoice.gmailMailboxOwner || ''
    });
  }

  // Export to global window scope
  window.BrevoMailer = {
    sendEmail,
    sendEmailViaGmail,
    sendViaGmailWithFallback,
    sendTicketEmail,
    sendQuotationEmail,
    sendInvoiceEmail,
    cleanEmailList
  };
})();
