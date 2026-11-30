import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireTeacher, withDb } from "./auth-middleware";
import { type ActivityScale, type Afl1Part } from "./grades";
import { DEFAULT_LEVELS } from "@/lib/levels";
import { AFL_CODES, type AflCode, toAfl } from "@/lib/afl";
import { CLIMBING_GRADES } from "@/lib/climbing";
import { BADMINTON_POOLS } from "@/lib/badminton";
import { ULTIMATE_TEAM_CODES } from "@/lib/ultimate";

export type CompetencyLevel = {
  id: string;
  label: string;
  position: number;
  tip?: string | null;
};
export type Competency = {
  id: string;
  label: string;
  afl: AflCode;
  position: number;
  progress_tip: string | null;
  max_points?: number | null;
  afl1_part?: Afl1Part | null;
  levels: CompetencyLevel[];
};
export type ActivityTree = {
  id: string;
  name: string;
  description: string | null;
  grading_scale?: ActivityScale | null;
  competencies: Competency[];
};

export type StudentPick = {
  id: string;
  first_name: string;
  last_name: string;
  student_code: string;
  class_names: string[];
};

/** Niveau attribué à un élève pour une compétence cible. */
export type StudentMark = { competency_id: string; level_id: string };

export type StudentProfileActivity = {
  activity_id: string;
  activity_name: string;
  /** Cotation d'escalade maximale réussie (uniquement activité Escalade). */
  climbing_grade: string | null;
  /** Poule de l'élève (uniquement activité Badminton). */
  badminton_pool: string | null;
  /** Équipe par couleur (uniquement activité Ultimate). */
  ultimate_team: string | null;
  competencies: {
    id: string;
    label: string;
    afl: AflCode;
    level_label: string;
    level_position: number;
    level_max: number;
    progress_tip: string | null;
    level_tip: string | null;
    /** Niveau immédiatement supérieur (N+1) tel que configuré par l'enseignant. */
    next_level_label: string | null;
    next_level_tip: string | null;
    /** Objectif quantifié (x/y) renseigné par l'enseignant, sinon null. */
    objective: { achieved: number; target: number } | null;
  }[];
};



const gradingScaleSchema = z.object({
  AFL1a: z.number().finite().min(0).max(100),
  AFL1b: z.number().finite().min(0).max(100),
  AFL2: z.number().finite().min(0).max(100),
  AFL3: z.number().finite().min(0).max(100),
});
const labelSchema = z.string().trim().min(1, "Champ requis").max(200);

export const listActivities = createServerFn({ method: "GET" })
  .middleware([requireTeacher])
  .handler(async ({ context }): Promise<ActivityTree[]> => {
    const rows = await context.sql<
      {
        activity_id: string;
        activity_name: string;
        activity_description: string | null;
        grading_scale: ActivityScale | null;
        max_points: number | null;
        afl1_part: Afl1Part | null;
        competency_id: string | null;
        competency_label: string | null;
        competency_position: number | null;
        competency_afl: string | null;
        progress_tip: string | null;
        level_id: string | null;
        level_label: string | null;
        level_position: number | null;
        level_tip: string | null;
      }[]
    >`
      select
        a.id as activity_id,
        a.name as activity_name,
        a.description as activity_description,
        a.grading_scale,
        c.max_points,
        c.afl1_part,
        c.id as competency_id,
        c.label as competency_label,
        c.position as competency_position,
        c.afl as competency_afl,
        c.progress_tip,
        l.id as level_id,
        l.label as level_label,
        l.position as level_position,
        l.tip as level_tip
      from activities a
      left join competencies c on c.activity_id = a.id
      left join competency_levels l on l.competency_id = c.id
      where a.teacher_id = ${context.userId}
      order by a.name asc, c.afl asc, c.position asc, l.position asc
    `;

    const activities = new Map<string, ActivityTree>();
    const competencies = new Map<string, Competency>();

    for (const row of rows) {
      let activity = activities.get(row.activity_id);
      if (!activity) {
        activity = {
          id: row.activity_id,
          name: row.activity_name,
          description: row.activity_description,
          grading_scale: row.grading_scale,
          competencies: [],
        };
        activities.set(row.activity_id, activity);
      }
      if (!row.competency_id) continue;

      let competency = competencies.get(row.competency_id);
      if (!competency) {
        competency = {
          id: row.competency_id,
          label: row.competency_label ?? "",
          afl: toAfl(row.competency_afl),
          position: row.competency_position ?? 0,
          progress_tip: row.progress_tip ?? null,
          max_points: row.max_points == null ? null : Number(row.max_points),
          afl1_part: row.afl1_part,
          levels: [],
        };
        competencies.set(row.competency_id, competency);
        activity.competencies.push(competency);
      }
      if (row.level_id) {
        competency.levels.push({
          id: row.level_id,
          label: row.level_label ?? "",
          position: row.level_position ?? 0,
          tip: row.level_tip ?? null,
        });
      }
    }

    return Array.from(activities.values());
  });

export const createActivity = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { name: string; description?: string | null }) =>
    z
      .object({ name: labelSchema, description: z.string().trim().max(1000).nullable().optional() })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const [row] = await context.sql<{ id: string }[]>`
      insert into activities (name, description, teacher_id)
      values (${data.name}, ${data.description ?? null}, ${context.userId})
      returning id
    `;
    if (!row) throw new Error("Création impossible");
    return { id: row.id };
  });

export const updateActivity = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { id: string; name?: string; description?: string | null; gradingScale?: ActivityScale }) =>
    z
      .object({
        id: z.string().uuid(),
        name: labelSchema.optional(),
        description: z.string().trim().max(1000).nullable().optional(),
        gradingScale: gradingScaleSchema.optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    if (data.name === undefined && data.description === undefined && data.gradingScale === undefined) return { ok: true };
    await context.sql`
      update activities set
        grading_scale = case when ${data.gradingScale !== undefined} then ${data.gradingScale ? context.sql.json(data.gradingScale) : null}::jsonb else grading_scale end,
        name = coalesce(${data.name ?? null}, name),
        description = case when ${data.description !== undefined} then ${data.description ?? null} else description end,
        updated_at = now()
      where id = ${data.id} and teacher_id = ${context.userId}
    `;
    return { ok: true };
  });

export const deleteActivity = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { id: string }) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await context.sql`
      delete from activities where id = ${data.id} and teacher_id = ${context.userId}
    `;
    return { ok: true };
  });

/** Crée une compétence cible avec ses propres niveaux (par défaut, personnalisables ensuite). */
export const createCompetency = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { activityId: string; label: string; afl?: string; levels?: string[] }) =>
    z
      .object({
        activityId: z.string().uuid(),
        label: labelSchema,
        afl: z.enum(AFL_CODES).optional(),
        levels: z.array(z.string().trim().max(200)).max(20).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const [row] = await context.sql<{ id: string }[]>`
      insert into competencies (activity_id, teacher_id, label, afl, position)
      select ${data.activityId}, ${context.userId}, ${data.label}, ${data.afl ?? "AFL1"},
             coalesce((select max(position) from competencies where activity_id = ${data.activityId}), 0) + 1
      where exists (
        select 1 from activities where id = ${data.activityId} and teacher_id = ${context.userId}
      )
      returning id
    `;
    if (!row) throw new Error("Activité introuvable");

    const labels = (data.levels ?? [...DEFAULT_LEVELS]).map((l) => l.trim()).filter(Boolean);
    let position = 0;
    for (const label of labels) {
      position += 1;
      await context.sql`
        insert into competency_levels (competency_id, teacher_id, label, position)
        values (${row.id}, ${context.userId}, ${label}, ${position})
      `;
    }
    return { id: row.id };
  });

export const updateCompetency = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { id: string; label?: string; afl?: string; progressTip?: string | null; maxPoints?: number | null; afl1Part?: Afl1Part }) =>
    z
      .object({
        id: z.string().uuid(),
        label: labelSchema.optional(),
        afl: z.enum(AFL_CODES).optional(),
        progressTip: z.string().trim().max(300).nullable().optional(),
        maxPoints: z.number().finite().min(0).max(100).nullable().optional(),
        afl1Part: z.enum(["a", "b"]).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    if (data.label === undefined && data.afl === undefined && data.progressTip === undefined && data.maxPoints === undefined && data.afl1Part === undefined)
      return { ok: true };
    await context.sql`
      update competencies set
        max_points = case when ${data.maxPoints !== undefined} then ${data.maxPoints ?? null}::numeric else max_points end,
        afl1_part = coalesce(${data.afl1Part ?? null}, afl1_part),
        label = coalesce(${data.label ?? null}, label),
        afl = coalesce(${data.afl ?? null}, afl),
        progress_tip = case when ${data.progressTip !== undefined} then ${data.progressTip || null} else progress_tip end,
        updated_at = now()
      where id = ${data.id} and teacher_id = ${context.userId}
    `;
    return { ok: true };
  });

export const deleteCompetency = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { id: string }) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await context.sql`
      delete from competencies where id = ${data.id} and teacher_id = ${context.userId}
    `;
    return { ok: true };
  });

export const addCompetencyLevel = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { competencyId: string; label: string }) =>
    z.object({ competencyId: z.string().uuid(), label: labelSchema }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await context.sql`
      insert into competency_levels (competency_id, teacher_id, label, position)
      select ${data.competencyId}, ${context.userId}, ${data.label},
             coalesce((select max(position) from competency_levels where competency_id = ${data.competencyId}), 0) + 1
      where exists (
        select 1 from competencies where id = ${data.competencyId} and teacher_id = ${context.userId}
      )
    `;
    return { ok: true };
  });

export const updateCompetencyLevel = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { id: string; label?: string; tip?: string | null }) =>
    z
      .object({
        id: z.string().uuid(),
        label: labelSchema.optional(),
        tip: z.string().trim().max(300).nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    if (data.label === undefined && data.tip === undefined) return { ok: true };
    await context.sql`
      update competency_levels set
        label = coalesce(${data.label ?? null}, label),
        tip = case when ${data.tip !== undefined} then ${data.tip || null} else tip end,
        updated_at = now()
      where id = ${data.id} and teacher_id = ${context.userId}
    `;
    return { ok: true };
  });

export const deleteCompetencyLevel = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { id: string }) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await context.sql`
      delete from competency_levels where id = ${data.id} and teacher_id = ${context.userId}
    `;
    return { ok: true };
  });

/** Échange l'ordre de deux niveaux d'une même compétence cible. */
export const swapCompetencyLevels = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { firstId: string; secondId: string }) =>
    z.object({ firstId: z.string().uuid(), secondId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const rows = await context.sql<{ id: string; position: number }[]>`
      select id, position from competency_levels
      where teacher_id = ${context.userId}
        and id in (${data.firstId}, ${data.secondId})
    `;
    if (rows.length !== 2) throw new Error("Niveaux introuvables");

    const [a, b] = rows;
    await context.sql`update competency_levels set position = ${b!.position} where id = ${a!.id}`;
    await context.sql`update competency_levels set position = ${a!.position} where id = ${b!.id}`;
    return { ok: true };
  });

export const listTeacherStudents = createServerFn({ method: "GET" })
  .middleware([requireTeacher])
  .handler(async ({ context }): Promise<StudentPick[]> => {
    const rows = await context.sql<
      {
        id: string;
        first_name: string;
        last_name: string;
        student_code: string;
        class_names: string[] | null;
      }[]
    >`
      select s.id, s.first_name, s.last_name, s.student_code,
             array_remove(array_agg(c.name), null) as class_names
      from students s
      left join class_students cs on cs.student_id = s.id
      left join classes c on c.id = cs.class_id
      where s.teacher_id = ${context.userId}
      group by s.id
      order by s.last_name asc, s.first_name asc
    `;
    return rows.map((row) => ({
      id: row.id,
      first_name: row.first_name,
      last_name: row.last_name,
      student_code: row.student_code,
      class_names: row.class_names ?? [],
    }));
  });

export const listStudentMarks = createServerFn({ method: "GET" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentId: string }) =>
    z.object({ studentId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }): Promise<StudentMark[]> => {
    return await context.sql<StudentMark[]>`
      select competency_id, level_id from student_competency_levels
      where student_id = ${data.studentId} and teacher_id = ${context.userId}
    `;
  });

/** Attribue un niveau précis à une compétence cible, pour un ou plusieurs élèves. */
export const setStudentLevel = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentIds: string[]; competencyId: string; levelId: string }) =>
    z
      .object({
        studentIds: z.array(z.string().uuid()).min(1).max(200),
        competencyId: z.string().uuid(),
        levelId: z.string().uuid(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await context.sql`
      insert into student_competency_levels (student_id, competency_id, level_id, teacher_id)
      select s.id, ${data.competencyId}, ${data.levelId}, ${context.userId}
      from students s
      where s.teacher_id = ${context.userId} and s.id = any(${data.studentIds}::uuid[])
      on conflict (student_id, competency_id)
      do update set level_id = excluded.level_id, updated_at = now()
    `;
    const { notifyStudents } = await import("./push.server");
    const [c] = await context.sql<{ label: string; name: string }[]>`
      select c.label, a.name from competencies c join activities a on a.id = c.activity_id where c.id = ${data.competencyId}`;
    await notifyStudents(context.sql, data.studentIds, {
      title: "🎯 Compétence mise à jour", body: c ? `${c.name} · ${c.label}` : "", url: "/eleve/progression",
    });
    return { saved: data.studentIds.length };
  });

/** Retire le niveau attribué (la compétence disparaît alors du profil élève). */
export const clearStudentLevel = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentIds: string[]; competencyId: string }) =>
    z
      .object({
        studentIds: z.array(z.string().uuid()).min(1).max(200),
        competencyId: z.string().uuid(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await context.sql`
      delete from student_competency_levels
      where teacher_id = ${context.userId}
        and competency_id = ${data.competencyId}
        and student_id = any(${data.studentIds}::uuid[])
    `;
    return { ok: true };
  });

/** Lecture seule : niveaux effectivement attribués à l'élève identifié par son cookie de session. */
export const getMyProfileCompetencies = createServerFn({ method: "GET" })
  .middleware([withDb])
  .handler(async ({ context }): Promise<StudentProfileActivity[]> => {
    const { getStudentSession } = await import("./student-qr.server");
    const session = await getStudentSession();
    const studentId = session.data.studentId;
    if (!studentId) return [];

    const rows = await context.sql<
      {
        activity_id: string;
        activity_name: string;
        competency_id: string;
        competency_label: string;
        competency_afl: string | null;
        progress_tip: string | null;
        level_label: string;
        level_position: number;
        level_tip: string | null;
        level_max: number | string;
        next_level_label: string | null;
        next_level_tip: string | null;
      }[]
    >`
      select
        a.id as activity_id,
        a.name as activity_name,
        c.id as competency_id,
        c.label as competency_label,
        c.afl as competency_afl,
        c.progress_tip,
        l.label as level_label,
        l.position as level_position,
        l.tip as level_tip,
        (select max(position) from competency_levels where competency_id = c.id) as level_max,
        (select nl.label from competency_levels nl
           where nl.competency_id = c.id and nl.position > l.position
           order by nl.position asc limit 1) as next_level_label,
        (select nl.tip from competency_levels nl
           where nl.competency_id = c.id and nl.position > l.position
           order by nl.position asc limit 1) as next_level_tip
      from student_competency_levels scl
      join competencies c on c.id = scl.competency_id
      join activities a on a.id = c.activity_id
      join competency_levels l on l.id = scl.level_id
      where scl.student_id = ${studentId}
      order by a.name asc, c.afl asc, c.position asc, c.label asc
    `;

    const objectives = await context.sql<
      { competency_id: string; achieved: number; target: number }[]
    >`
      select competency_id, achieved, target from student_competency_objectives
      where student_id = ${studentId}
    `;
    const objectiveByCompetency = new Map(
      objectives.map((row) => [
        row.competency_id,
        { achieved: Number(row.achieved), target: Number(row.target) },
      ]),
    );

    const climbing = await context.sql<{ activity_id: string; grade: string }[]>`
      select activity_id, grade from student_climbing_grades
      where student_id = ${studentId}
    `;
    const gradeByActivity = new Map(climbing.map((row) => [row.activity_id, row.grade]));

    const pools = await context.sql<{ activity_id: string; pool: string }[]>`
      select activity_id, pool from student_badminton_pools
      where student_id = ${studentId}
    `;
    const poolByActivity = new Map(pools.map((row) => [row.activity_id, row.pool]));

    const teams = await context.sql<{ activity_id: string; team: string }[]>`
      select activity_id, team from student_ultimate_teams
      where student_id = ${studentId}
    `;
    const teamByActivity = new Map(teams.map((row) => [row.activity_id, row.team]));

    // Une activité sans séquence programmée pour la classe n'apparaît nulle part.
    const { loadStudentScope, loadProgrammedActivityIds } = await import("./program.server");
    const scope = await loadStudentScope(context.sql, studentId);
    if (!scope) return [];
    const programmedIds = await loadProgrammedActivityIds(
      context.sql,
      scope.teacherId,
      scope.classIds,
    );

    const grouped = new Map<string, StudentProfileActivity>();

    // Une poule, une cotation ou une équipe s'affiche même sans compétence évaluée.
    const extraIds = [
      ...new Set([...gradeByActivity.keys(), ...poolByActivity.keys(), ...teamByActivity.keys()]),
    ].filter((id) => programmedIds.has(id));
    if (extraIds.length > 0) {
      const extraActivities = await context.sql<{ id: string; name: string }[]>`
        select id, name from activities where id = any(${extraIds}::uuid[])
      `;
      for (const activity of extraActivities) {
        grouped.set(activity.id, {
          activity_id: activity.id,
          activity_name: activity.name,
          climbing_grade: gradeByActivity.get(activity.id) ?? null,
          badminton_pool: poolByActivity.get(activity.id) ?? null,
          ultimate_team: teamByActivity.get(activity.id) ?? null,
          competencies: [],
        });
      }
    }

    for (const row of rows) {
      if (!programmedIds.has(row.activity_id)) continue;
      const entry: StudentProfileActivity = grouped.get(row.activity_id) ?? {
        activity_id: row.activity_id,
        activity_name: row.activity_name,
        climbing_grade: gradeByActivity.get(row.activity_id) ?? null,
        badminton_pool: poolByActivity.get(row.activity_id) ?? null,
        ultimate_team: teamByActivity.get(row.activity_id) ?? null,
        competencies: [],
      };
      entry.competencies.push({
        id: row.competency_id,
        label: row.competency_label,
        afl: toAfl(row.competency_afl),
        level_label: row.level_label,
        level_position: row.level_position,
        level_max: Math.max(row.level_position, Number(row.level_max) || 0),
        progress_tip: row.progress_tip ?? null,
        level_tip: row.level_tip ?? null,
        next_level_label: row.next_level_label ?? null,
        next_level_tip: row.next_level_tip ?? null,
        objective: objectiveByCompetency.get(row.competency_id) ?? null,
      });
      grouped.set(row.activity_id, entry);
    }


    return Array.from(grouped.values());

  });

/** Cotation d'escalade maximale réussie par un élève (activité Escalade). */
export const getStudentClimbingGrade = createServerFn({ method: "GET" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentId: string; activityId: string }) =>
    z.object({ studentId: z.string().uuid(), activityId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }): Promise<string | null> => {
    const rows = await context.sql<{ grade: string }[]>`
      select grade from student_climbing_grades
      where teacher_id = ${context.userId}
        and student_id = ${data.studentId}
        and activity_id = ${data.activityId}
      limit 1
    `;
    return rows[0]?.grade ?? null;
  });

/** Enregistre la cotation d'escalade pour un ou plusieurs élèves. */
export const setStudentClimbingGrade = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentIds: string[]; activityId: string; grade: string }) =>
    z
      .object({
        studentIds: z.array(z.string().uuid()).min(1).max(200),
        activityId: z.string().uuid(),
        grade: z.enum(CLIMBING_GRADES),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await context.sql`
      insert into student_climbing_grades (teacher_id, student_id, activity_id, grade)
      select ${context.userId}, s.id, ${data.activityId}, ${data.grade}
      from students s
      where s.teacher_id = ${context.userId} and s.id = any(${data.studentIds}::uuid[])
      on conflict (student_id, activity_id)
      do update set grade = excluded.grade, updated_at = now()
    `;
    return { saved: data.studentIds.length };
  });

/** Retire la cotation d'escalade enregistrée. */
export const clearStudentClimbingGrade = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentIds: string[]; activityId: string }) =>
    z
      .object({
        studentIds: z.array(z.string().uuid()).min(1).max(200),
        activityId: z.string().uuid(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await context.sql`
      delete from student_climbing_grades
      where teacher_id = ${context.userId}
        and activity_id = ${data.activityId}
        and student_id = any(${data.studentIds}::uuid[])
    `;
    return { ok: true };
  });

/** Poule de badminton renseignée pour un élève. */
export const getStudentBadmintonPool = createServerFn({ method: "GET" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentId: string; activityId: string }) =>
    z.object({ studentId: z.string().uuid(), activityId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }): Promise<string | null> => {
    const rows = await context.sql<{ pool: string }[]>`
      select pool from student_badminton_pools
      where teacher_id = ${context.userId}
        and student_id = ${data.studentId}
        and activity_id = ${data.activityId}
      limit 1
    `;
    return rows[0]?.pool ?? null;
  });

/** Enregistre la poule de badminton pour un ou plusieurs élèves. */
export const setStudentBadmintonPool = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentIds: string[]; activityId: string; pool: string }) =>
    z
      .object({
        studentIds: z.array(z.string().uuid()).min(1).max(200),
        activityId: z.string().uuid(),
        pool: z.enum(BADMINTON_POOLS),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await context.sql`
      insert into student_badminton_pools (teacher_id, student_id, activity_id, pool)
      select ${context.userId}, s.id, ${data.activityId}, ${data.pool}
      from students s
      where s.teacher_id = ${context.userId} and s.id = any(${data.studentIds}::uuid[])
      on conflict (student_id, activity_id)
      do update set pool = excluded.pool, updated_at = now()
    `;
    return { saved: data.studentIds.length };
  });

/** Retire la poule de badminton enregistrée. */
export const clearStudentBadmintonPool = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentIds: string[]; activityId: string }) =>
    z
      .object({
        studentIds: z.array(z.string().uuid()).min(1).max(200),
        activityId: z.string().uuid(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await context.sql`
      delete from student_badminton_pools
      where teacher_id = ${context.userId}
        and activity_id = ${data.activityId}
        and student_id = any(${data.studentIds}::uuid[])
    `;
    return { ok: true };
  });

/** Équipe (couleur) d'un élève pour une activité d'ultimate. */
export const getStudentUltimateTeam = createServerFn({ method: "GET" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentId: string; activityId: string }) =>
    z.object({ studentId: z.string().uuid(), activityId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }): Promise<string | null> => {
    const rows = await context.sql<{ team: string }[]>`
      select team from student_ultimate_teams
      where teacher_id = ${context.userId}
        and student_id = ${data.studentId}
        and activity_id = ${data.activityId}
      limit 1
    `;
    return rows[0]?.team ?? null;
  });

/** Composition des équipes pour une activité (tous les élèves de l'enseignant). */
export const listUltimateTeams = createServerFn({ method: "GET" })
  .middleware([requireTeacher])
  .inputValidator((input: { activityId: string }) =>
    z.object({ activityId: z.string().uuid() }).parse(input),
  )
  .handler(
    async ({ data, context }): Promise<{ student_id: string; team: string }[]> =>
      await context.sql<{ student_id: string; team: string }[]>`
        select student_id, team from student_ultimate_teams
        where teacher_id = ${context.userId} and activity_id = ${data.activityId}
      `,
  );

/** Affecte une équipe (couleur) à un ou plusieurs élèves. */
export const setStudentUltimateTeam = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentIds: string[]; activityId: string; team: string }) =>
    z
      .object({
        studentIds: z.array(z.string().uuid()).min(1).max(200),
        activityId: z.string().uuid(),
        team: z.enum(ULTIMATE_TEAM_CODES),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await context.sql`
      insert into student_ultimate_teams (teacher_id, student_id, activity_id, team)
      select ${context.userId}, s.id, ${data.activityId}, ${data.team}
      from students s
      where s.teacher_id = ${context.userId} and s.id = any(${data.studentIds}::uuid[])
      on conflict (student_id, activity_id)
      do update set team = excluded.team, updated_at = now()
    `;
    return { saved: data.studentIds.length };
  });

/** Retire l'équipe enregistrée. */
export const clearStudentUltimateTeam = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentIds: string[]; activityId: string }) =>
    z
      .object({
        studentIds: z.array(z.string().uuid()).min(1).max(200),
        activityId: z.string().uuid(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await context.sql`
      delete from student_ultimate_teams
      where teacher_id = ${context.userId}
        and activity_id = ${data.activityId}
        and student_id = any(${data.studentIds}::uuid[])
    `;
    return { ok: true };
  });

/** Objectifs quantifiés (x/y) d'un élève, par compétence. */
export const listStudentObjectives = createServerFn({ method: "GET" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentId: string }) =>
    z.object({ studentId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const rows = await context.sql<
      { competency_id: string; achieved: number; target: number }[]
    >`
      select competency_id, achieved, target from student_competency_objectives
      where teacher_id = ${context.userId} and student_id = ${data.studentId}
    `;
    return rows.map((row) => ({
      competency_id: row.competency_id,
      achieved: Number(row.achieved),
      target: Number(row.target),
    }));
  });

/** Enregistre un objectif quantifié x/y pour un ou plusieurs élèves. */
/** Récap des objectifs quantifiés (balises) de tous les élèves pour une activité. */
export const listActivityObjectives = createServerFn({ method: "GET" })
  .middleware([requireTeacher])
  .inputValidator((input: { activityId: string }) =>
    z.object({ activityId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const rows = await context.sql<
      { student_id: string; competency_id: string; achieved: number; target: number }[]
    >`
      select o.student_id, o.competency_id, o.achieved, o.target
      from student_competency_objectives o
      join competencies c on c.id = o.competency_id
      where o.teacher_id = ${context.userId} and c.activity_id = ${data.activityId}
    `;
    return rows.map((row) => ({
      student_id: row.student_id,
      competency_id: row.competency_id,
      achieved: Number(row.achieved),
      target: Number(row.target),
    }));
  });

export const setStudentObjective = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator(
    (input: { studentIds: string[]; competencyId: string; achieved: number; target: number }) =>
      z
        .object({
          studentIds: z.array(z.string().uuid()).min(1).max(200),
          competencyId: z.string().uuid(),
          achieved: z.number().int().min(0).max(999),
          target: z.number().int().min(1).max(999),
        })
        .refine((v) => v.achieved <= v.target, "Le résultat ne peut pas dépasser l'objectif")
        .parse(input),
  )
  .handler(async ({ data, context }) => {
    await context.sql`
      insert into student_competency_objectives (teacher_id, student_id, competency_id, achieved, target)
      select ${context.userId}, s.id, c.id, ${data.achieved}, ${data.target}
      from students s
      join competencies c on c.id = ${data.competencyId} and c.teacher_id = ${context.userId}
      where s.teacher_id = ${context.userId} and s.id = any(${data.studentIds}::uuid[])
      on conflict (student_id, competency_id)
      do update set achieved = excluded.achieved, target = excluded.target, updated_at = now()
    `;
    return { saved: data.studentIds.length };
  });

/** Retire l'objectif quantifié. */
export const clearStudentObjective = createServerFn({ method: "POST" })
  .middleware([requireTeacher])
  .inputValidator((input: { studentIds: string[]; competencyId: string }) =>
    z
      .object({
        studentIds: z.array(z.string().uuid()).min(1).max(200),
        competencyId: z.string().uuid(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await context.sql`
      delete from student_competency_objectives
      where teacher_id = ${context.userId}
        and competency_id = ${data.competencyId}
        and student_id = any(${data.studentIds}::uuid[])
    `;
    return { ok: true };
  });
