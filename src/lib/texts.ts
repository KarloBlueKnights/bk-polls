export const privacyText = (anonymous: boolean) =>
  anonymous
    ? "This poll is anonymous. We record that you voted, but not what you chose."
    : "This poll is not anonymous. Your answers are stored together with your office or chapter.";
