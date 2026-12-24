import { interviewCases, planErrors } from "../../src/interview/plan";

for (const error of planErrors) console.error(error);
if (planErrors.length) process.exitCode = 1;
process.stdout.write(`${interviewCases.size} interviewable cases\n`);
