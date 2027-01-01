import {
  AuthEmailForm,
  AuthLayout,
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  WelcomeActions,
  toast,
} from "@duckbot/ui";
import { useEffect, useState } from "react";
import { useFeaturesConfig } from "../../app/config";
import { useNavigation } from "../../navigation";
import type { AuthController } from "./auth-screen";

/**
 * Mobile auth (Figma K2–K4). K2 Welcome: brand panel, Continue with Google / GitHub / email.
 * Email opens a bottom drawer: K3 sign up (`/sign-up`) or K4 sign in (`/sign-in`). The switch line
 * changes the route and keeps the drawer open (`?email=1`). Same logic as the web card.
 */
export function WelcomeScreen({ auth }: { auth: AuthController }) {
  const { authServer } = useFeaturesConfig();
  const nav = useNavigation();
  const [open, setOpen] = useState(nav.search["email"] === "1");
  useEffect(() => {
    if (nav.search["email"] === "1") setOpen(true);
  }, [nav.search]);
  // Google/GitHub errors have no form to show them while the drawer is closed.
  useEffect(() => {
    if (!open && auth.error) toast.error(auth.error);
  }, [open, auth.error]);
  return (
    <AuthLayout viewport="mobile">
      <WelcomeActions
        onGoogle={auth.onGoogle}
        onGitHub={auth.onGitHub}
        onEmail={() => setOpen(true)}
        pendingProvider={auth.pendingProvider}
        locked={auth.status === "submitting"}
      />
      {authServer?.(auth.status === "submitting" || !!auth.pendingProvider)}
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent>
          <DrawerHeader className="items-start">
            <DrawerTitle className="text-left font-semibold">
              {auth.mode === "sign-up" ? "Create your Duck Bot account" : "Sign in to Duck Bot"}
            </DrawerTitle>
          </DrawerHeader>
          <AuthEmailForm
            mode={auth.mode}
            status={auth.status}
            error={auth.error}
            fieldErrors={auth.fieldErrors}
            onSubmit={auth.submit}
            onSwitch={() => auth.switchMode({ email: "1" })}
            onForgot={auth.onForgot}
          />
        </DrawerContent>
      </Drawer>
    </AuthLayout>
  );
}
