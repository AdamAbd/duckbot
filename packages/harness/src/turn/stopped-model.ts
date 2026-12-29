import { CHOOSE_ANOTHER, VENDOR_LABELS, type ModelStop, type ModelVendor } from "@duckbot/domain";

/**
 * How each vendor says that it does not have a Model:
 * - OpenAI and Vercel AI Gateway: the code `model_not_found`, or "The model `x` does not exist".
 * - Anthropic: `not_found_error`, which the Messages API has only for the Model.
 * - Google: "models/x is not found for API version v1beta".
 * - OpenRouter: "x is not a valid model ID" and "No endpoints found for x". "No endpoints found that support tool use" is
 *   a different problem.
 * - Workers AI: "No such model", or the error 5028 for a stopped one.
 */
const UNKNOWN_MODEL =
  /model_not_found|\bnot_found_error\b|\bmodels?\b[^\n]{0,120}\b(?:does not exist|not found|(?:was|has been) (?:deprecated|retired|shut ?down|decommissioned|removed)|no longer available)|not a valid model id|no endpoints found for |no such model|\b5028\b/i;

/**
 * True: a request failed because the vendor does not have the Model. After the stop date, each "not found" means this. The
 * date never stops a request, because it can be wrong. `failure`: the HTTP status, then the text of the vendor. The text can
 * quote the User, so nothing else may use it.
 */
export function isModelGone(failure: string, stop: ModelStop | null | undefined): boolean {
  const status = /\b[45]\d\d\b/.exec(failure)?.[0];
  if (stop?.stopped && (status === "404" || status === "410")) return true;
  // A key without access to one Model gets 403.
  return (!status || ["400", "404", "410", "422"].includes(status)) && UNKNOWN_MODEL.test(failure);
}

/** The sentence for the User. Without a passed date, Duck Bot does not know that the Model stopped. */
export const stoppedModelText = (vendor: ModelVendor, model: string, stop: ModelStop | null | undefined) =>
  `${VENDOR_LABELS[vendor]} ${stop?.stopped ? `stopped ${model} on ${stop.day}` : `does not offer ${model} now`}. ${CHOOSE_ANOTHER}`;
