import { runSaga, type SagaStep } from "./runSaga.js";

/**
 * Employee onboarding context used across the saga steps.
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

export type OnboardingOptions = {
  department?: string;
  /** Simulate an external webhook failure on assign-department. */
  failAssignDepartment?: boolean;
  /** Simulate compensation failure while cancelling the welcome email. */
  failEmailCompensation?: boolean;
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

export function sendWelcomeEmailStep(
  failCompensation = false,
): SagaStep<OnboardingContext> {
  return {
    id: "send-welcome-email",
    name: "Send welcome email",
    async execute(context) {
      if (!context.accountId) throw new Error("account missing");
      return { ...context, emailSent: true };
    },
    async compensate(context) {
      if (failCompensation) throw new Error("email compensation webhook failed");
      const { emailSent: _removed, ...rest } = context;
      return noteCompensation(rest, "cancelled-welcome-email");
    },
  };
}

export function assignDepartmentStep(
  department = "engineering",
  fail = false,
): SagaStep<OnboardingContext> {
  return {
    id: "assign-department",
    name: "Assign department",
    async execute(context) {
      if (!context.accountId) throw new Error("account missing");
      if (fail) throw new Error("department webhook failed");
      return { ...context, department };
    },
    async compensate(context) {
      const { department: _removed, ...rest } = context;
      return noteCompensation(rest, "removed-department");
    },
  };
}

export function onboardingSteps(
  options: OnboardingOptions | string = {},
): SagaStep<OnboardingContext>[] {
  const opts: OnboardingOptions =
    typeof options === "string" ? { department: options } : options;

  return [
    createAccountStep(),
    sendWelcomeEmailStep(opts.failEmailCompensation === true),
    assignDepartmentStep(opts.department ?? "engineering", opts.failAssignDepartment === true),
  ];
}

export async function runOnboardingSaga(input: {
  employeeName: string;
  email: string;
  department?: string;
  failAssignDepartment?: boolean;
  failEmailCompensation?: boolean;
}) {
  return runSaga(
    onboardingSteps({
      department: input.department,
      failAssignDepartment: input.failAssignDepartment,
      failEmailCompensation: input.failEmailCompensation,
    }),
    {
      employeeName: input.employeeName,
      email: input.email,
    },
  );
}
