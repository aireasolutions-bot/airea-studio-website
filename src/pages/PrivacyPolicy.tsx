import { PageSections } from "@/components/PageSections";
import { Seo } from "@/components/Seo";
import { EditableEyebrow } from "@/components/ui";
import { useC, editable } from "@/content/ContentProvider";
import { PRIVACY_POLICY } from "@/lib/legal";
import { breadcrumbSchema } from "@/lib/seo";

export function PrivacyPolicy() {
  const c = useC();

  const policy = (
    <section className="relative overflow-hidden pb-24 pt-32 md:pt-40">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-blue-radial" />
      <div className="pointer-events-none absolute inset-0 -z-10 bg-grid opacity-[0.32] [mask-image:radial-gradient(ellipse_at_top,black,transparent_62%)]" />

      <div className="wrap">
        <div className="mx-auto max-w-3xl text-center">
          <div className="flex justify-center">
            <EditableEyebrow k="privacy.eyebrow" defaultLabel="Legal" />
          </div>
          <h1
            className="mt-6 font-display text-[clamp(40px,6vw,72px)] leading-[1.02] tracking-[-0.02em] text-ink"
            {...editable("privacy.title")}
          >
            {c("privacy.title", PRIVACY_POLICY.title)}
          </h1>
          <p className="mt-5 font-mono text-[12px] uppercase tracking-wider text-ink-3" {...editable("privacy.updated")}>
            {c("privacy.updated", PRIVACY_POLICY.updated)}
          </p>
        </div>

        <div className="mx-auto mt-14 max-w-3xl overflow-hidden rounded-3xl border border-line bg-white shadow-soft">
          <div className="border-b border-line bg-paper px-6 py-6 md:px-8">
            <p className="text-[15px] leading-relaxed text-ink-2" {...editable("privacy.intro", "richtext")}>
              {c("privacy.intro", PRIVACY_POLICY.intro)}
            </p>
          </div>

          <div className="divide-y divide-line">
            {PRIVACY_POLICY.sections.map((section, i) => (
              <article key={section.title} className="px-6 py-7 md:px-8 md:py-8">
                <h2 className="font-display text-[clamp(24px,3vw,34px)] leading-tight tracking-[-0.01em] text-ink" {...editable(`privacy.section${i}.title`)}>
                  {c(`privacy.section${i}.title`, section.title)}
                </h2>
                <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-ink-2" {...editable(`privacy.section${i}.body`, "richtext")}>
                  {c(`privacy.section${i}.body`, section.body)}
                </p>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );

  return (
    <>
      <Seo
        path="/privacy-policy"
        jsonLd={[
          breadcrumbSchema([
            { name: "Home", path: "/" },
            { name: "Privacy Policy", path: "/privacy-policy" },
          ]),
        ]}
      />
      <PageSections page="privacy-policy" sections={{ policy }} />
    </>
  );
}
