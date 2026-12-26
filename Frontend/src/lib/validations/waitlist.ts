import { z } from "zod";

export const TEAM_SIZES = ["1-10", "11-50", "51-200", "200+"] as const;

export const PRIMARY_GOALS = [
  { value: "workflow-speed", label: "Accelerate team workflows" },
  { value: "precision-analytics", label: "Precision analytics & telemetry" },
  { value: "team-alignment", label: "Cross-functional alignment" },
  { value: "custom-integration", label: "API & custom integrations" },
] as const;

export const waitlistSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Please enter at least 2 characters for your name.")
    .max(80, "Name must be 80 characters or fewer."),
  workEmail: z
    .string()
    .trim()
    .email("Please enter a valid work email address.")
    .max(120, "Email must be 120 characters or fewer."),
  company: z
    .string()
    .trim()
    .min(2, "Please enter your company or project name.")
    .max(80, "Company name must be 80 characters or fewer."),
  teamSize: z.enum(TEAM_SIZES, {
    error: "Please select your team size.",
  }),
  primaryGoal: z.enum(
    ["workflow-speed", "precision-analytics", "team-alignment", "custom-integration"],
    {
      error: "Please select your primary goal.",
    }
  ),
  notes: z
    .string()
    .trim()
    .max(300, "Notes must be 300 characters or fewer.")
    .optional()
    .or(z.literal("")),
});

export type WaitlistFormValues = z.infer<typeof waitlistSchema>;
