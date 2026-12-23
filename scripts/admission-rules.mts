// Who lets a pull request into the release queue. Only an admin of the repository does, and
// only by approving the commit that is the head of the pull request now. The write role is not
// enough, and the release bot never admits its own work.
//
// GitHub records the commit of a review, and does not record the commit a label was added on. So
// a label counts only on a branch of the repository itself, never on a pull request from a fork.

/** One approval: who gave it, their role in the repository, and the commit it was given on. */
export interface Approval {
  readonly login: string;
  /** The role as GitHub gives a collaborator's permission: admin, write, read or none. */
  readonly role: string;
  readonly commit: string;
  readonly by: 'review' | 'label' | 'hand';
}

/** The pull request as it is now, and the login of the release bot. */
export interface Asked {
  readonly head: string;
  readonly bot: string;
  readonly fork: boolean;
}

/** The admin whose approval of the head commit lets the pull request in, or undefined. */
export function admittedBy(
  approvals: readonly Approval[],
  { head, bot, fork }: Asked,
): string | undefined {
  return approvals.find(
    approval =>
      approval.role === 'admin' &&
      approval.login !== bot &&
      approval.commit === head &&
      !(fork && approval.by === 'label'),
  )?.login;
}
