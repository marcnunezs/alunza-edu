import type { StudentProgress } from '@alunza/contracts';

export type AdmissionFixture = {
  organizationId: string;
  classId: string;
  activityId: string;
  assignmentId: string;
  exerciseVersionId: string;
  studentId: string;
  studentEmail: string;
  teacherId: string;
  teacherEmail: string;
};

export const api = 'http://127.0.0.1:4350';
export const sel = (name: string) => `[data-cy="${name}"]`;

export function guardAdmissionOrigins() {
  const web = 'http://127.0.0.1:3350';
  const auth = 'http://127.0.0.1:21421';
  expect(Cypress.config('baseUrl')).to.equal(web);
  cy.env(['apiBaseUrl', 'authUrl'], { log: false }).then((env) => {
    expect(env.apiBaseUrl).to.equal(api);
    expect(env.authUrl).to.equal(auth);
  });
  cy.intercept({ resourceType: /xhr|fetch/, middleware: true }, (request) => {
    if (![web, api, auth].includes(new URL(request.url).origin)) {
      request.destroy();
      throw new Error('ADMISSION_BROWSER_WRONG_ORIGIN');
    }
  });
  cy.intercept({ resourceType: /xhr|fetch/ }, { log: false });
}

export function signIn(email: string) {
  cy.visit('/acceso');
  cy.get('#email').type(email, { log: false });
  cy.env(['fixturePassword'], { log: false }).then(({ fixturePassword }) =>
    cy.get('#password').type(String(fixturePassword), {
      parseSpecialCharSequences: false,
      log: false,
    }),
  );
  cy.contains('button', /^Iniciar sesión$/).click();
  cy.location('pathname').should('equal', '/inicio');
}

export function openExercise(fixture: AdmissionFixture) {
  const activity = `/actividades/${fixture.activityId}`;
  cy.visit(activity);
  cy.get(
    `${sel('published-exercise')} a[href="${activity}/ejercicios/${fixture.assignmentId}"]`,
  ).click();
  cy.get(sel('student-code')).should('be.visible');
}

export function studentProgress(
  fixture: AdmissionFixture,
  authorization: string,
): Cypress.Chainable<StudentProgress> {
  return cy
    .request<{ data: StudentProgress }>({
      url: `${api}/api/v1/me/progress`,
      qs: { classId: fixture.classId, activityId: fixture.activityId },
      headers: { Authorization: authorization },
      log: false,
    })
    .then(({ status, body: { data } }) => {
      expect(status).to.equal(200);
      expect(data.classId).to.equal(fixture.classId);
      expect(data.filters).to.deep.equal({
        activityId: fixture.activityId,
        conceptId: null,
      });
      return data;
    });
}
