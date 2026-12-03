'use client';

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Role } from '@alunza/contracts';
import { roleLabels } from '@/components/identity-forms';
import { Button } from '@/components/ui/button';
import { roleTourSteps, type RoleTourStep } from './role-tour-steps';

type Target = RoleTourStep['target'];
const TourContext = createContext<{ target: Target; panel: ReactNode } | null>(
  null,
);

export function TourStop({
  target,
  children,
}: {
  target: Target;
  children: ReactNode;
}) {
  const tour = useContext(TourContext);
  const active = tour?.target === target;
  return (
    <div
      data-tour-target={target}
      className={
        active
          ? 'w-full space-y-3 rounded-xl ring-2 ring-primary ring-offset-4 ring-offset-background'
          : undefined
      }
    >
      {active ? tour.panel : null}
      {children}
    </div>
  );
}

function Practice({
  practice,
}: {
  practice: NonNullable<RoleTourStep['practice']>;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const answer = selected === null ? null : practice.answers[selected];
  return (
    <fieldset className="space-y-2 rounded-lg border bg-card p-3">
      <legend className="px-1 text-sm font-semibold">
        {practice.question}
      </legend>
      <div className="flex flex-wrap gap-2">
        {practice.answers.map((item, index) => (
          <Button
            key={item.label}
            type="button"
            variant={selected === index ? 'default' : 'outline'}
            aria-pressed={selected === index}
            onClick={() => setSelected(index)}
          >
            {item.label}
          </Button>
        ))}
      </div>
      <p role="status" className="text-sm empty:hidden">
        {answer ? (
          <>
            <strong>
              {answer.correct ? 'Correcto. ' : 'Prueba otra opción. '}
            </strong>
            {answer.feedback}
          </>
        ) : null}
      </p>
    </fieldset>
  );
}

export function RoleTour({
  organizationId,
  role,
  startOpen = false,
  children,
}: {
  organizationId: string;
  role: Role;
  startOpen?: boolean;
  children?: ReactNode;
}) {
  const scope = `${organizationId}:${role}`;
  const [tour, setTour] = useState<{ scope: string; index: number | null }>(
    () => ({
      scope,
      index: startOpen ? 0 : null,
    }),
  );
  if (tour.scope !== scope) setTour({ scope, index: null });
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const returnToLauncher = useRef(false);
  const steps = roleTourSteps[role];
  const index = tour.scope === scope ? tour.index : null;
  const step = index === null ? undefined : steps[index];

  useEffect(() => {
    if (step) {
      panel.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView({ block: 'start' });
    } else if (returnToLauncher.current) {
      launcher.current?.focus();
      returnToLauncher.current = false;
    }
  }, [step]);

  function close(finished: boolean) {
    returnToLauncher.current = true;
    setTour({ scope, index: finished ? steps.length : null });
  }

  const cue =
    step && index !== null
      ? {
          target: step.target,
          panel: (
            <section
              key={index}
              ref={panel}
              tabIndex={-1}
              aria-label="Tutorial guiado"
              aria-describedby="tutorial-progress tutorial-title tutorial-description"
              onKeyDown={(event) => {
                if (event.key === 'Escape') close(false);
              }}
              className="scroll-mt-4 space-y-3 rounded-xl bg-secondary p-4 text-secondary-foreground focus-visible:outline-2 focus-visible:outline-ring sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-primary">
                <span>Tutorial · {roleLabels[role]}</span>
                <span id="tutorial-progress">
                  Paso {index + 1} de {steps.length}
                </span>
              </div>
              <h2 id="tutorial-title" className="text-xl font-semibold">
                {step.title}
              </h2>
              <p
                id="tutorial-description"
                className="max-w-prose text-sm leading-relaxed"
              >
                {step.description}
              </p>
              {step.practice ? <Practice practice={step.practice} /> : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={index === 0}
                  onClick={() => setTour({ scope, index: index - 1 })}
                >
                  Anterior
                </Button>
                {index + 1 === steps.length ? (
                  <Button type="button" onClick={() => close(true)}>
                    Finalizar
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={() => setTour({ scope, index: index + 1 })}
                  >
                    Siguiente
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => close(false)}
                >
                  Salir del tutorial
                </Button>
              </div>
            </section>
          ),
        }
      : null;

  return (
    <TourContext.Provider value={cue}>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          ref={launcher}
          type="button"
          variant="outline"
          onClick={() => {
            if (step) panel.current?.focus();
            else setTour({ scope, index: 0 });
          }}
        >
          {step ? 'Volver al paso actual' : 'Iniciar tutorial'}
        </Button>
        {index === steps.length ? (
          <span role="status" className="text-sm">
            Tutorial completado.
          </span>
        ) : null}
      </div>
      {children ?? cue?.panel}
    </TourContext.Provider>
  );
}
