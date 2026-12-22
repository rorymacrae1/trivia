// Public surface of the content module for other modules (ADR-0008 §2).
export {
  category,
  dailyChallenge,
  dailyChallengeQuestion,
  question,
  questionAnswer,
  questionVersion,
} from './tables'
export { createQuestionLoader, type LoadPinnedQuestions, type QuestionPin } from './questions'
export { contentRoutes, listCategories } from './categories'
export { dailyDaysAhead } from './horizon'
