import type { ModelSlots, ModelVendor, VendorEntry } from "@duckbot/domain";

/**
 * A vendor's models plus every Model a Model Slot uses from it (on, at the end). A vendor added by
 * onboarding or by its key started with no models, so its page said `0 models` (D10).
 */
export function withSlotModels(
  models: VendorEntry["models"],
  vendor: ModelVendor,
  slots: ModelSlots,
): VendorEntry["models"] {
  const out = [...models];
  for (const slot of [slots.main, slots.background, slots.backup]) {
    if (slot?.model.vendor === vendor && !out.some((m) => m.id === slot.model.model)) {
      out.push({ id: slot.model.model, enabled: true });
    }
  }
  return out;
}
