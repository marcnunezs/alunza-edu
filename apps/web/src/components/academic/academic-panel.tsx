'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useSession } from '@/components/session-provider';
import { SelectField, roleLabels } from '@/components/identity-forms';
import { RoleTour, TourStop } from '@/components/role-tour';
import { Button } from '@/components/ui/button';
import { Courses } from './courses';
import { Classes } from './classes';
import { Concepts } from './concepts';
import { ExerciseLibrary } from './exercise-panel';

export function AcademicPanel({
  initialOrganization,
}: {
  initialOrganization?: string;
}) {
  const { identity } = useSession();
  const [selected, setSelected] = useState(initialOrganization ?? '');
  const params = useSearchParams();
  useEffect(() => {
    // The link from Inicio starts the tour once, including when this page is refreshed.
    const url = new URL(window.location.href);
    if (url.searchParams.has('tutorial')) {
      url.searchParams.delete('tutorial');
      window.history.replaceState(null, '', url);
    }
  }, []);
  if (identity.status !== 'ready') return null;
  const memberships = identity.data.memberships.filter(
    (item) => item.accessMode === 'OPERATE',
  );
  const membership =
    memberships.find((item) => item.organizationId === selected) ??
    memberships[0];
  return (
    <div className="space-y-7">
      <header className="space-y-3">
        <p className="text-sm font-semibold text-primary">
          Programación I · JavaScript
        </p>
        <h1 className="text-3xl font-semibold">Clases y contenido</h1>
        <p className="max-w-2xl text-muted-foreground">
          Organiza tus clases, prepara actividades y conserva tus soluciones.
        </p>
      </header>
      {!membership ? (
        <p>No hay una organización activa disponible para trabajar.</p>
      ) : (
        <RoleTour
          organizationId={membership.organizationId}
          role={membership.role}
          startOpen={
            params.get('tutorial') === '1' &&
            params.get('org') === membership.organizationId
          }
        >
          <TourStop target="organization">
            <SelectField
              label="Organización de trabajo"
              name="academicOrganization"
              value={membership.organizationId}
              onChange={(event) => setSelected(event.target.value)}
            >
              {memberships.map((item) => (
                <option key={item.organizationId} value={item.organizationId}>
                  {item.organizationName} · {roleLabels[item.role]}
                </option>
              ))}
            </SelectField>
          </TourStop>
          <div
            key={`${membership.organizationId}:${membership.role}`}
            className="space-y-7"
          >
            {membership.role === 'ADMIN' ? (
              <TourStop target="courses">
                <Courses orgId={membership.organizationId} />
              </TourStop>
            ) : null}
            <TourStop target="classes">
              <Classes
                orgId={membership.organizationId}
                role={membership.role}
              />
            </TourStop>
            {membership.role === 'ADMIN' ? (
              <TourStop target="concepts">
                <Concepts orgId={membership.organizationId} />
              </TourStop>
            ) : null}
            {membership.role !== 'STUDENT' ? (
              <TourStop target="exercises">
                <ExerciseLibrary
                  orgId={membership.organizationId}
                  canCreate={membership.role === 'TEACHER'}
                />
              </TourStop>
            ) : null}
            {membership.role === 'ADMIN' ? (
              <TourStop target="governance">
                <Button asChild variant="outline">
                  <Link href="/administracion/organizaciones">
                    Gestionar organización
                  </Link>
                </Button>
              </TourStop>
            ) : null}
          </div>
        </RoleTour>
      )}
    </div>
  );
}
