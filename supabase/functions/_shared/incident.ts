type IncidentSeverity = 'warning' | 'error' | 'critical';

type IncidentInput = {
  source: string;
  severity: IncidentSeverity;
  code: string;
  summary: string;
  context?: Record<string, unknown>;
  fingerprintParts?: Array<string | number | null | undefined>;
  release?: string;
};

type SupabaseAdmin = {
  rpc: (name: string, params: Record<string, unknown>) => PromiseLike<{
    data: unknown;
    error: { message?: string } | null;
  }>;
};

const SENSITIVE_KEY = /authorization|cookie|password|token|secret|receipt|email|phone|address|ip|signed.?url/i;

function sanitize(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[truncated]';
  if (value == null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return value.length > 500 ? `${value.slice(0, 500)}...` : value;
  if (Array.isArray(value)) return value.slice(0, 20).map(item => sanitize(item, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => !SENSITIVE_KEY.test(key))
        .slice(0, 30)
        .map(([key, item]) => [key, sanitize(item, depth + 1)]),
    );
  }
  return String(value);
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function incidentRows(data: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(data)) return data as Array<Record<string, unknown>>;
  if (data && typeof data === 'object') return [data as Record<string, unknown>];
  return [];
}

async function sendAlertEmail(input: IncidentInput, incidentId: string, occurrences: number) {
  const apiKey = Deno.env.get('RESEND_API_KEY') ?? '';
  const to = Deno.env.get('MONITOR_ALERT_EMAIL')
    ?? Deno.env.get('ADMIN_EMAIL')
    ?? 'store@darolfath.com';
  const from = Deno.env.get('EMAIL_FROM') ?? 'Dar Alfath Monitor <info@darolfath.com>';
  if (!apiKey || !to) {
    console.warn('[incident] email skipped: monitoring email configuration is missing');
    return;
  }

  const safeContext = sanitize(input.context ?? {}) as Record<string, unknown>;
  const contextRows = Object.entries(safeContext)
    .map(([key, value]) => `<tr><td style="padding:6px;border:1px solid #ddd"><b>${escapeHtml(key)}</b></td><td style="padding:6px;border:1px solid #ddd">${escapeHtml(typeof value === 'string' ? value : JSON.stringify(value))}</td></tr>`)
    .join('');
  const subject = `[${input.severity.toUpperCase()}] ${input.source}: ${input.code}`;
  const html = `
    <div dir="rtl" style="font-family:Arial,sans-serif;max-width:720px;margin:auto;color:#10233f">
      <h2 style="color:${input.severity === 'critical' ? '#b42318' : '#b54708'}">تنبيه مراقبة دار الفتح</h2>
      <p><b>الملخص:</b> ${escapeHtml(input.summary)}</p>
      <p><b>المصدر:</b> ${escapeHtml(input.source)} &nbsp; <b>الكود:</b> ${escapeHtml(input.code)}</p>
      <p><b>درجة الخطورة:</b> ${escapeHtml(input.severity)} &nbsp; <b>عدد مرات الحدوث:</b> ${occurrences}</p>
      <p><b>رقم الحادث:</b> ${escapeHtml(incidentId)}</p>
      ${contextRows ? `<table style="border-collapse:collapse;width:100%">${contextRows}</table>` : ''}
      <p style="font-size:12px;color:#667085">لا تتضمن هذه الرسالة كلمات مرور أو رموز دفع أو روابط ملفات موقعة.</p>
    </div>`;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, html }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Resend returned ${response.status}: ${(await response.text()).slice(0, 300)}`);
}

export async function reportIncident(admin: SupabaseAdmin, input: IncidentInput): Promise<void> {
  try {
    const fingerprintSource = [input.source, input.code, input.release ?? '', ...(input.fingerprintParts ?? [])]
      .map(value => String(value ?? ''))
      .join('|');
    const fingerprint = await sha256(fingerprintSource);
    const context = sanitize(input.context ?? {}) as Record<string, unknown>;
    const { data, error } = await admin.rpc('record_app_incident', {
      p_fingerprint: fingerprint,
      p_source: input.source,
      p_severity: input.severity,
      p_code: input.code,
      p_summary: input.summary,
      p_context: context,
      p_environment: Deno.env.get('APP_ENV') ?? 'production',
      p_release: input.release ?? null,
    });
    if (error) {
      console.error('[incident] record failed:', error.message);
      return;
    }
    const row = incidentRows(data)[0];
    if (row?.should_notify !== true) return;
    const incidentId = String(row.incident_id ?? '');
    try {
      await sendAlertEmail(input, incidentId, Number(row.occurrence_count ?? 1));
    } catch (error) {
      if (incidentId) {
        const { error: releaseError } = await admin.rpc('release_app_incident_notification', {
          p_incident_id: incidentId,
        });
        if (releaseError) console.error('[incident] notification release failed:', releaseError.message);
      }
      throw error;
    }
  } catch (error) {
    // Monitoring must never turn a recoverable commerce failure into a larger outage.
    console.error('[incident] reporting failed:', error);
  }
}
