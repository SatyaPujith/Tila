# MCQ Feature Implementation for TILA Assessment System

## Overview
Added Multiple Choice Questions (MCQ) support to the TILA assessment system, allowing lecturers to create assessments with both coding questions and MCQs.

## Changes Made

### 1. Database Models

#### Question Model (`server/models/Question.js`)
- Added `type` field: enum `['coding', 'mcq']`, default `'coding'`
- Added MCQ-specific fields:
  - `options`: Array of strings (option texts)
  - `correctOption`: Number (index of correct option, 0-based)
  - `explanation`: String (explanation for the correct answer)

#### Assessment Model (`server/models/Assessment.js`)
- Updated `questions` schema to include:
  - `type` field: enum `['coding', 'mcq']`, default `'coding'`

#### AssessmentAttempt Model (`server/models/AssessmentAttempt.js`)
- Updated `answerSchema` to handle both question types:
  - Added `type` field
  - Added `selectedOption` field for MCQ answers (0-based index)
  - Existing `language` and `code` fields remain for coding questions

### 2. Frontend Components

#### QuestionManager Component (`components/platform/QuestionManager.tsx`)
- Added `MCQEditor` component for creating/editing MCQ questions:
  - Title, statement, topic, difficulty fields
  - Dynamic options management (2-10 options)
  - Radio button selection for correct answer
  - Explanation field for the correct answer
  - Validation to ensure at least 2 options and one correct answer
  - Support for `forAssessment` mode (auto-approve and add to assessment)

- Updated `emptyQuestion()` to include MCQ fields
- Updated `QuestionEditor` to explicitly mark questions as `type: 'coding'`

#### LecturerWorkspace Component (`components/platform/LecturerWorkspace.tsx`)
- Updated `AssessmentEditor` to support question type selection:
  - Changed "Create new question" button to two buttons:
    - "New MCQ" - opens MCQEditor
    - "New coding question" - opens QuestionEditor
  - Updated question display to show type badge (MCQ/Coding)
  - Updated `save` function to include question type in payload
  - Added import for `MCQEditor`

#### AssessmentRunner Component (`components/platform/AssessmentRunner.tsx`)
- Updated state management to handle both question types:
  - Modified `answers` state to include `type`, `selectedOption` fields
  - Updated `load()` to initialize MCQ answers with `selectedOption: null`
  - Updated `saveDirty()` to send appropriate payload based on question type

- Added MCQ interface:
  - Clean, centered layout showing question statement
  - Radio button options with letter labels (A, B, C, D...)
  - Visual feedback for selected option
  - Exam mode compatible (respects copy-paste restrictions)

- Updated submit confirmation:
  - Shows question type (MCQ/Coding) for each question
  - Correctly detects if MCQ is answered (selectedOption !== null)

### 3. User Flow

#### For Lecturers (Question Creation):
1. Click "New MCQ" or "New coding question" in assessment builder
2. For MCQ:
   - Enter title, topic, difficulty
   - Write question statement (supports markdown and images)
   - Add 2-10 options
   - Select correct answer via radio button
   - Add explanation for correct answer
   - Save & add to assessment (auto-approved)

#### For Students (Taking Assessment):
1. MCQ questions display with clean interface
2. Click radio button to select answer
3. Visual confirmation of selected option
4. Auto-save works for both MCQ and coding questions
5. Submit confirmation shows MCQ vs Coding and answered status

## Backend Changes Required

The following server-side changes are needed to fully support MCQs:

### 1. Question Routes (`server/routes/questions.js`)
- Update create/update endpoints to accept and validate MCQ fields
- Ensure `type`, `options`, `correctOption`, `explanation` are handled

### 2. Assessment Routes (`server/routes/assessments.js`)
- Update `saveAnswer` endpoint to handle MCQ answers:
  ```javascript
  if (answer.type === 'mcq') {
    // Save selectedOption
  } else {
    // Save language and code
  }
  ```

### 3. Assessment Evaluation (`server/services/assessmentService.js`)
- Add MCQ evaluation logic:
  ```javascript
  if (question.type === 'mcq') {
    const correct = answer.selectedOption === question.correctOption;
    return {
      verdict: correct ? 'accepted' : 'wrong_answer',
      passed: correct ? 1 : 0,
      total: 1,
      marksAwarded: correct ? maxMarks : 0,
      maxMarks
    };
  }
  ```

### 4. Question Validation
- Ensure MCQ questions have:
  - At least 2 options
  - Valid correctOption index (0 to options.length-1)
  - Non-empty explanation (optional but recommended)

## Testing Checklist

- [ ] Create MCQ from assessment builder
- [ ] Edit existing MCQ
- [ ] Add both MCQ and coding questions to same assessment
- [ ] Save MCQ answer during assessment
- [ ] Submit assessment with mixed question types
- [ ] Verify MCQ evaluation (correct/incorrect)
- [ ] Check results display for MCQ questions
- [ ] Test with proctoring enabled
- [ ] Verify autosave for MCQ answers
- [ ] Test MCQ in bulk import
- [ ] Verify MCQ in question bank management

## Migration Notes

Existing questions will default to `type: 'coding'` due to the schema default.
No data migration required as new fields have defaults.

## Future Enhancements

1. Multiple correct answers support
2. Partial credit for MCQs
3. Image options support
4. Question randomization (shuffle options)
5. MCQ analytics (which options students chose)
6. Explanation display after submission
