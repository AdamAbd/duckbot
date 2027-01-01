import { Button } from "@duckbot/ui";
import { ChevronLeft } from "lucide-react";
import { useNavigation } from "../../navigation";
export function AdminBack() {
  const nav = useNavigation();
  return (
    <div className="mb-2 flex h-14 items-center md:hidden">
      <Button
        size="icon"
        variant="outline"
        className="size-11"
        aria-label="Admin"
        onClick={() => nav.navigate("/admin")}
      >
        <ChevronLeft />
      </Button>
    </div>
  );
}
