import { requireOptionalNativeModule } from "expo";

// An earlier development build can load the same JavaScript bundle.
export const androidInput = requireOptionalNativeModule<{
  inCall(): boolean;
  showKeyboard(): Promise<void>;
}>("DuckInput");
