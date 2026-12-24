import type { SupabaseClient } from "@supabase/supabase-js";
import { reportCertifierFailure } from "@/lib/notifications/opsAlerts";

const CERTIFIER_API_URL = "https://api.certifier.io/v1/credentials";
const CERTIFIER_API_VERSION = process.env.CERTIFIER_API_VERSION ?? "2022-10-26";

/**
 * Retake rule: the latest attempt overrides earlier ones, so when a retake
 * is evaluated, the credential from an earlier attempt is invalidated.
 *
 * Order of operations (not atomic — see notes):
 *   1. Find an 'issued' credential_issuances row for user + simulation that
 *      belongs to an EARLIER attempt (session_id differs, or — for legacy
 *      rows with no session_id — it was issued before this attempt started).
 *   2. Mark it 'revoked' in our DB first. This is what actually hides it:
 *      the portfolio and results page only show status === 'issued'.
 *   3. Best-effort delete in Certifier. Certifier documents no "revoke"
 *      endpoint, only a permanent "Delete a credential". A failure here is
 *      logged, not thrown — the DB row stays 'revoked' and certifier_credential_id
 *      is kept so the delete can be retried manually.
 *
 * Never throws: a revocation problem must not fail the candidate's evaluation.
 * Returns whether an earlier credential was revoked in our DB (Spec 23 uses
 * this to tell the candidate; a failed Certifier delete still counts).
 */
export async function revokeSupersededCredential(
  admin: SupabaseClient,
  params: { userId: string; simulationSlug: string; sessionId: string; sessionStartedAt: string | null },
): Promise<{ revoked: boolean }> {
  const { userId, simulationSlug, sessionId, sessionStartedAt } = params;
  let revoked = false;
  try {
    const { data: row, error } = await admin
      .from("credential_issuances")
      .select("id, session_id, issued_at, status, certifier_credential_id")
      .eq("candidate_user_id", userId)
      .eq("simulation_id", simulationSlug)
      .maybeSingle();

    if (error) {
      console.error("[revokeSupersededCredential] lookup failed", { userId, simulationSlug, error: error.message });
      return { revoked };
    }
    if (!row || row.status !== "issued") return { revoked };

    const belongsToEarlierAttempt = row.session_id
      ? row.session_id !== sessionId
      : !!sessionStartedAt && row.issued_at < sessionStartedAt;
    if (!belongsToEarlierAttempt) return { revoked };

    const { error: updateError } = await admin
      .from("credential_issuances")
      .update({ status: "revoked", revoked_at: new Date().toISOString() })
      .eq("id", row.id);

    if (updateError) {
      console.error("[revokeSupersededCredential] DB revoke failed", {
        userId, simulationSlug, issuanceId: row.id, error: updateError.message,
      });
      return { revoked };
    }
    revoked = true;

    const certifierKey = process.env.CERTIFIER_API_KEY;
    if (!row.certifier_credential_id || !certifierKey) {
      console.warn("[revokeSupersededCredential] skipped Certifier delete (no credential id or API key)", {
        issuanceId: row.id,
      });
      return { revoked };
    }

    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 20_000);
    try {
      const res = await fetch(`${CERTIFIER_API_URL}/${row.certifier_credential_id}`, {
        method: "DELETE",
        signal: abort.signal,
        headers: {
          Authorization: `Bearer ${certifierKey}`,
          "Certifier-Version": CERTIFIER_API_VERSION,
        },
      });
      if (res.ok || res.status === 404) {
        console.log("[revokeSupersededCredential] Certifier credential deleted", {
          issuanceId: row.id, certifierStatus: res.status,
        });
      } else {
        console.error("[revokeSupersededCredential] Certifier delete failed — retry manually", {
          issuanceId: row.id,
          certifierCredentialId: row.certifier_credential_id,
          status: res.status,
          body: await res.text().catch(() => ""),
        });
        await reportCertifierFailure({
          stage: "delete",
          issuanceId: row.id as string,
          detail: `Certifier returned ${res.status} for credential ${row.certifier_credential_id}`,
        });
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.error("[revokeSupersededCredential] threw", {
      userId, simulationSlug, err: err instanceof Error ? err.message : String(err),
    });
  }
  return { revoked };
}
