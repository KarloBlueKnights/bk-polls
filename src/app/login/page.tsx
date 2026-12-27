import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { isTest } from "@/lib/mail";
import { LoginForm } from "./form";

export default async function LoginPage() {
  if (await currentUser()) redirect("/admin");
  return <LoginForm withCode={!isTest()} />;
}
