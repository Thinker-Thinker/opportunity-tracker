import { Link } from "wouter";

export default function AccessRequested() {
  return (
    <main className="grid min-h-screen place-items-center bg-background p-6">
      <section className="soft-card w-full max-w-md p-9 text-center">
        <p className="eyebrow">Opportunity Atlas</p>
        <h1 className="editorial-title mt-4 text-3xl">Your request is in.</h1>
        <p className="mt-4 text-sm leading-6 text-muted-foreground">
          The site is invite-only for now. We've noted your Google account, and you'll be able to sign in as soon as you're approved. Try again later from the home page.
        </p>
        <Link href="/" className="mt-6 inline-block text-sm font-semibold text-primary hover:underline">Back to the home page</Link>
      </section>
    </main>
  );
}
