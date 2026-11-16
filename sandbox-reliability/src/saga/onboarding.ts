import { runSaga, type SagaStep } from "./runSaga.js";

/**
 * Employee onboarding context used across the saga steps.
 * Day 1: happy path only. Compensation is added on Day 2.
 */
export type OnboardingContext = {
  employeeName: string;
  email: string;
  accountId?: string;
  emailSent?: boolean;
  department?: string;
};

export function createAccountStep(): SagaStep<OnboardingContext> {
  return {
    id: "create-account",
    name: "Create employee account",
    async execute(context) {
      return {
        ...context,
        accountId: `acc_${context.employeeName.toLowerCase().replace(/\s+/g, "_")}`,
      };
    },
  };
}

export function sendWelcomeEmailStep(): SagaStep<OnboardingContext> {
  return {
    id: "send-welcome-email",
    name: "Send welcome email",
    async execute(context) {
      if (!context.accountId) throw new Error("account missing");
      return { ...context, emailSent: true };
    },
  };
}

export function assignDepartmentStep(
  department = "engineering",
): SagaStep<OnboardingContext> {
  return {
    id: "assign-department",
    name: "Assign department",
    async execute(context) {
      if (!context.accountId) throw new Error("account missing");
      return { ...context, department };
    },
  };
}

export function onboardingSteps(
  department = "engineering",
): SagaStep<OnboardingContext>[] {
  return [
    createAccountStep(),
    sendWelcomeEmailStep(),
    assignDepartmentStep(department),
  ];
}

export async function runOnboardingSaga(input: {
  employeeName: string;
  email: string;
  department?: string;
}) {
  return runSaga(onboardingSteps(input.department), {
    employeeName: input.employeeName,
    email: input.email,
  });
}
