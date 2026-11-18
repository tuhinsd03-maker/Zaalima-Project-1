import { runSaga, type SagaStep } from "./runSaga.js";

/**
 * Employee onboarding context used across the saga steps.
 * Day 2: each step has a compensate (undo) action.
 */
export type OnboardingContext = {
  employeeName: string;
  email: string;
  accountId?: string;
  emailSent?: boolean;
  department?: string;
  /** Log of undo actions that already ran (for demos and tests). */
  compensations?: string[];
};

function noteCompensation(context: OnboardingContext, action: string): OnboardingContext {
  return {
    ...context,
    compensations: [...(context.compensations ?? []), action],
  };
}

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
    async compensate(context) {
      const { accountId: _removed, ...rest } = context;
      return noteCompensation(rest, "deleted-account");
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
    async compensate(context) {
      const { emailSent: _removed, ...rest } = context;
      return noteCompensation(rest, "cancelled-welcome-email");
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
    async compensate(context) {
      const { department: _removed, ...rest } = context;
      return noteCompensation(rest, "removed-department");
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
