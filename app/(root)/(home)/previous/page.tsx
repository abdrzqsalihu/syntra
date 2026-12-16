import { redirect } from "next/navigation";

export default function Previous() {
  redirect("/meetings?view=past");
}
