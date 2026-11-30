import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Search, Users, X } from "lucide-react";
import { toast } from "sonner";

import {
  listActivities,
  listStudentMarks,
  listTeacherStudents,
  setStudentLevel,
  clearStudentLevel,
  getStudentClimbingGrade,
  setStudentClimbingGrade,
  clearStudentClimbingGrade,
  getStudentBadmintonPool,
  setStudentBadmintonPool,
  clearStudentBadmintonPool,
  getStudentUltimateTeam,
  setStudentUltimateTeam,
  clearStudentUltimateTeam,
  listUltimateTeams,
  listStudentObjectives,
  listActivityObjectives,
  setStudentObjective,
  clearStudentObjective,
} from "@/lib/competencies.functions";
import { isOrientationActivity } from "@/lib/orientation";
import { ObjectiveBar } from "@/components/eps/ObjectiveBar";
import { CLIMBING_GRADES, isClimbingActivity } from "@/lib/climbing";
import { BADMINTON_POOLS, isBadmintonActivity } from "@/lib/badminton";
import { ULTIMATE_TEAMS, isUltimateActivity, ultimateTeam } from "@/lib/ultimate";
import { AFL_HINTS, AFL_LABELS, groupByAfl } from "@/lib/afl";

import {
  listStudentEngagement,
  getStudentStrengthChoices,
  getStudentGoalChoice,
  setStudentEngagement,
  clearStudentEngagement,
} from "@/lib/engagement.functions";
import {
  ENGAGEMENT_INDICATORS,
  ENGAGEMENT_LEVELS,
  strength as findStrength,
  goal as findGoal,
} from "@/lib/engagement";
import { listClasses } from "@/lib/classes.functions";
import { listClassStudents } from "@/lib/achievements.functions";
import { ActivityIcon, ActivityIconBadge } from "@/components/eps/ActivityIcon";
import { useProgrammedActivities } from "@/hooks/use-programmed-activities";

export const Route = createFileRoute("/_authenticated/prof/competences")({
  head: () => ({
    meta: [
      { title: "Évaluer les compétences — EPS Progress" },
      {
        name: "description",
        content:
          "Attribuez à chaque élève un niveau pour chaque compétence cible d'une activité, en un seul clic.",
      },
      { property: "og:title", content: "Évaluer les compétences — EPS Progress" },
      {
        property: "og:description",
        content:
          "Attribution rapide des niveaux par compétence cible, élève par élève ou en groupe.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: QuickCompetencies,
});

function QuickCompetencies() {
  const queryClient = useQueryClient();
  const fetchStudents = useServerFn(listTeacherStudents);
  const fetchActivities = useServerFn(listActivities);
  const fetchMarks = useServerFn(listStudentMarks);
  const setLevel = useServerFn(setStudentLevel);
  const clearLevel = useServerFn(clearStudentLevel);
  const fetchEngagement = useServerFn(listStudentEngagement);
  const fetchStrengthChoices = useServerFn(getStudentStrengthChoices);
  const fetchGoalChoice = useServerFn(getStudentGoalChoice);
  const saveEngagement = useServerFn(setStudentEngagement);
  const removeEngagement = useServerFn(clearStudentEngagement);

  const fetchClasses = useServerFn(listClasses);
  const fetchClassStudents = useServerFn(listClassStudents);

  const [classId, setClassId] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<"last" | "first">("last");
  const [activityId, setActivityId] = useState<string>("");
  const [attribMode, setAttribMode] = useState<"eleve" | "groupe" | "balises">("eleve");

  const students = useQuery({ queryKey: ["teacher-students"], queryFn: () => fetchStudents() });
  const activities = useQuery({ queryKey: ["activities"], queryFn: () => fetchActivities() });
  const classes = useQuery({ queryKey: ["classes"], queryFn: () => fetchClasses() });
  const classStudents = useQuery({
    queryKey: ["class-students", classId],
    queryFn: () => fetchClassStudents({ data: { classId } }),
    enabled: Boolean(classId),
  });

  const soloId = selected.length === 1 ? selected[0]! : null;
  const marks = useQuery({
    queryKey: ["student-marks", soloId],
    queryFn: () => fetchMarks({ data: { studentId: soloId! } }),
    enabled: Boolean(soloId),
  });
  const engagement = useQuery({
    queryKey: ["student-engagement", soloId],
    queryFn: () => fetchEngagement({ data: { studentId: soloId! } }),
    enabled: Boolean(soloId),
  });
  const strengthChoices = useQuery({
    queryKey: ["student-strength-choices", soloId],
    queryFn: () => fetchStrengthChoices({ data: { studentId: soloId! } }),
    enabled: Boolean(soloId),
  });
  const goalChoice = useQuery({
    queryKey: ["student-goal-choice", soloId],
    queryFn: () => fetchGoalChoice({ data: { studentId: soloId! } }),
    enabled: Boolean(soloId),
  });

  const engagementByCode = useMemo(() => {
    const map = new Map<string, number>();
    for (const mark of engagement.data ?? []) map.set(mark.indicator_code, mark.level);
    return map;
  }, [engagement.data]);

  const chosenStrengths = (strengthChoices.data ?? [])
    .map((code) => findStrength(code))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const chosenGoal = goalChoice.data ? findGoal(goalChoice.data) : undefined;

  async function handleEngagementChange(indicatorCode: string, value: string) {
    if (!selected.length) {
      toast.error("Sélectionne au moins un élève");
      return;
    }
    try {
      if (value) {
        await saveEngagement({
          data: { studentIds: selected, indicatorCode, level: Number(value) },
        });
        toast.success("Implication enregistrée");
      } else {
        await removeEngagement({ data: { studentIds: selected, indicatorCode } });
        toast.success("Indicateur retiré");
      }
      await queryClient.invalidateQueries({ queryKey: ["student-engagement"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Échec de l'enregistrement");
    }
  }

  /** Seules les activités programmées pour la classe sélectionnée sont évaluables. */
  const programmed = useProgrammedActivities({ classId });
  const programmedIds = programmed.ids;
  const activityList = useMemo(() => {
    const all = activities.data ?? [];
    return programmedIds ? all.filter((a) => programmedIds.has(a.id)) : all;
  }, [activities.data, programmedIds]);
  const activity = activityList.find((a) => a.id === activityId) ?? null;
  const isClimbing = isClimbingActivity(activity?.name);
  const isBadminton = isBadmintonActivity(activity?.name);
  const isUltimate = isUltimateActivity(activity?.name);
  const isOrientation = isOrientationActivity(activity?.name);

  const fetchObjectives = useServerFn(listStudentObjectives);
  const fetchActivityObjectives = useServerFn(listActivityObjectives);
  const orientationActivities = activityList.filter((a) => isOrientationActivity(a.name));
  const [recapActivityId, setRecapActivityId] = useState("");
  const recapActivity =
    orientationActivities.find((a) => a.id === recapActivityId) ?? orientationActivities[0] ?? null;
  const recap = useQuery({
    queryKey: ["student-objectives", "recap", recapActivity?.id],
    queryFn: () => fetchActivityObjectives({ data: { activityId: recapActivity!.id } }),
    enabled: attribMode === "balises" && Boolean(recapActivity),
  });
  const objectives = useQuery({
    queryKey: ["student-objectives", soloId],
    queryFn: () => fetchObjectives({ data: { studentId: soloId! } }),
    enabled: Boolean(soloId && isOrientation),
  });

  const fetchClimbingGrade = useServerFn(getStudentClimbingGrade);
  const saveClimbingGrade = useServerFn(setStudentClimbingGrade);
  const removeClimbingGrade = useServerFn(clearStudentClimbingGrade);

  const climbingGrade = useQuery({
    queryKey: ["student-climbing-grade", soloId, activity?.id],
    queryFn: () =>
      fetchClimbingGrade({ data: { studentId: soloId!, activityId: activity!.id } }),
    enabled: Boolean(soloId && activity?.id && isClimbing),
  });

  async function handleClimbingChange(value: string) {
    if (!selected.length || !activity) {
      toast.error("Sélectionne au moins un élève");
      return;
    }
    try {
      if (value) {
        await saveClimbingGrade({
          data: { studentIds: selected, activityId: activity.id, grade: value as never },
        });
        toast.success(`Cotation ${value} enregistrée`);
      } else {
        await removeClimbingGrade({ data: { studentIds: selected, activityId: activity.id } });
        toast.success("Cotation retirée");
      }
      await queryClient.invalidateQueries({ queryKey: ["student-climbing-grade"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Échec de l'enregistrement");
    }
  }

  const fetchBadmintonPool = useServerFn(getStudentBadmintonPool);
  const saveBadmintonPool = useServerFn(setStudentBadmintonPool);
  const removeBadmintonPool = useServerFn(clearStudentBadmintonPool);

  const badmintonPool = useQuery({
    queryKey: ["student-badminton-pool", soloId, activity?.id],
    queryFn: () =>
      fetchBadmintonPool({ data: { studentId: soloId!, activityId: activity!.id } }),
    enabled: Boolean(soloId && activity?.id && isBadminton),
  });

  async function handleBadmintonChange(value: string) {
    if (!selected.length || !activity) {
      toast.error("Sélectionne au moins un élève");
      return;
    }
    try {
      if (value) {
        await saveBadmintonPool({
          data: { studentIds: selected, activityId: activity.id, pool: value as never },
        });
        toast.success(`Poule ${value} enregistrée`);
      } else {
        await removeBadmintonPool({ data: { studentIds: selected, activityId: activity.id } });
        toast.success("Poule retirée");
      }
      await queryClient.invalidateQueries({ queryKey: ["student-badminton-pool"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Échec de l'enregistrement");
    }
  }

  const fetchUltimateTeam = useServerFn(getStudentUltimateTeam);
  const saveUltimateTeam = useServerFn(setStudentUltimateTeam);
  const removeUltimateTeam = useServerFn(clearStudentUltimateTeam);
  const fetchUltimateTeams = useServerFn(listUltimateTeams);

  const ultimateTeamValue = useQuery({
    queryKey: ["student-ultimate-team", soloId, activity?.id],
    queryFn: () => fetchUltimateTeam({ data: { studentId: soloId!, activityId: activity!.id } }),
    enabled: Boolean(soloId && activity?.id && isUltimate),
  });

  const ultimateTeams = useQuery({
    queryKey: ["ultimate-teams", activity?.id],
    queryFn: () => fetchUltimateTeams({ data: { activityId: activity!.id } }),
    enabled: Boolean(activity?.id && isUltimate),
  });

  async function handleUltimateChange(value: string) {
    if (!selected.length || !activity) {
      toast.error("Sélectionne au moins un élève");
      return;
    }
    try {
      if (value) {
        await saveUltimateTeam({
          data: { studentIds: selected, activityId: activity.id, team: value },
        });
        toast.success(`Équipe ${ultimateTeam(value)?.label ?? value} enregistrée`);
      } else {
        await removeUltimateTeam({ data: { studentIds: selected, activityId: activity.id } });
        toast.success("Équipe retirée");
      }
      await queryClient.invalidateQueries({ queryKey: ["student-ultimate-team"] });
      await queryClient.invalidateQueries({ queryKey: ["ultimate-teams"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Échec de l'enregistrement");
    }
  }

  const markByCompetency = useMemo(() => {
    const map = new Map<string, string>();
    for (const mark of marks.data ?? []) map.set(mark.competency_id, mark.level_id);
    return map;
  }, [marks.data]);


  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const all = students.data ?? [];
    const classIds = new Set((classStudents.data ?? []).map((student) => student.id));
    let list = classId ? all.filter((student) => classIds.has(student.id)) : all;
    if (term) {
      list = list.filter((s) =>
        `${s.first_name} ${s.last_name} ${s.student_code} ${s.class_names.join(" ")}`
          .toLowerCase()
          .includes(term),
      );
    }
    return [...list].sort((a, b) =>
      sortBy === "last"
        ? `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`, "fr")
        : `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`, "fr"),
    );
  }, [students.data, query, classId, classStudents.data, sortBy]);

  /** Nom affiché : l'ordre suit le tri choisi (NOM Prénom ou Prénom NOM). */
  function displayName(student: { first_name: string; last_name: string }) {
    return sortBy === "last"
      ? `${student.last_name.toUpperCase()} ${student.first_name}`
      : `${student.first_name} ${student.last_name.toUpperCase()}`;
  }

  function toggle(id: string) {
    if (attribMode === "eleve") {
      setSelected((prev) => (prev.includes(id) ? [] : [id]));
      return;
    }
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["student-marks"] });
  }

  async function handleChange(competencyId: string, levelId: string) {
    if (!selected.length) {
      toast.error("Sélectionne au moins un élève");
      return;
    }
    try {
      if (levelId) {
        await setLevel({ data: { studentIds: selected, competencyId, levelId } });
        toast.success(
          selected.length > 1 ? `Niveau attribué à ${selected.length} élèves` : "Niveau attribué",
        );
      } else {
        await clearLevel({ data: { studentIds: selected, competencyId } });
        toast.success("Niveau retiré");
      }
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Échec de l'enregistrement");
    }
  }

  const selectedNames = (students.data ?? [])
    .filter((s) => selected.includes(s.id))
    .map((s) => s.first_name);

  return (
    <div className="animate-slide-up space-y-8">
      <header className="space-y-1">
        <p className="mono-label text-primary">Attribution des niveaux</p>
        <h1 className="display-title text-3xl lg:text-4xl">Évaluer les compétences</h1>
        <p className="text-sm text-muted-foreground">
          Choisis un élève (ou plusieurs), une activité, puis le niveau de chaque compétence cible.
        </p>
        <div
          role="tablist"
          aria-label="Mode d'évaluation"
          className="inline-flex rounded-full border border-border bg-background p-1"
        >
          {(
            [
              { code: "eleve", label: "👤 Par élève" },
              { code: "groupe", label: "👥 En groupe" },
              { code: "balises", label: "🎯 Récap balises" },
            ] as const
          ).map((item) => (
            <button
              key={item.code}
              role="tab"
              aria-selected={attribMode === item.code}
              onClick={() => {
                setAttribMode(item.code);
                if (item.code === "eleve" && selected.length > 1) {
                  setSelected((prev) => prev.slice(0, 1));
                }
              }}
              className={`rounded-full px-4 py-1.5 text-xs font-bold uppercase transition-colors ${
                attribMode === item.code
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {attribMode === "balises" ? (
        <section className="space-y-4 rounded-3xl border border-border bg-surface p-5">
          <div className="flex flex-wrap items-end gap-4">
            <label className="space-y-1.5">
              <span className="mono-label text-muted-foreground">Classe</span>
              <select
                value={classId}
                onChange={(event) => setClassId(event.target.value)}
                className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-primary"
              >
                <option value="">Toutes mes classes</option>
                {(classes.data ?? []).map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name} · {row.school_year}
                  </option>
                ))}
              </select>
            </label>
            {orientationActivities.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {orientationActivities.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={recapActivity?.id === a.id}
                    onClick={() => setRecapActivityId(a.id)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                      recapActivity?.id === a.id
                        ? "bg-primary text-primary-foreground"
                        : "border border-border text-muted-foreground hover:bg-accent"
                    }`}
                  >
                    {a.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          {!recapActivity ? (
            <p className="text-sm text-muted-foreground">
              Aucune course d'orientation programmée pour cette classe.
            </p>
          ) : (() => {
            const comps = recapActivity.competencies.filter((c) => c.afl === "AFL2");
            const rows = recap.data ?? [];
            if (comps.length === 0)
              return <p className="text-sm text-muted-foreground">Aucune compétence AFL2 dans cette activité.</p>;
            return (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className="border-b border-border text-left">
                      <th className="py-2 pr-4 font-semibold">Élève</th>
                      {comps.map((c) => (
                        <th key={c.id} className="px-3 py-2 text-xs font-semibold">{c.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((s) => (
                      <tr key={s.id} className="border-b border-border/50">
                        <td className="py-2.5 pr-4 font-medium">{displayName(s)}</td>
                        {comps.map((c) => {
                          const o = rows.find((r) => r.student_id === s.id && r.competency_id === c.id);
                          return (
                            <td key={c.id} className="px-3 py-2.5">
                              {o ? (
                                <div className="min-w-[140px]"><ObjectiveBar achieved={o.achieved} target={o.target} /></div>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {recap.isPending && <p className="pt-2 text-xs text-muted-foreground">Chargement…</p>}
              </div>
            );
          })()}
        </section>
      ) : (
      <div className="grid items-stretch gap-6 lg:grid-cols-[320px_1fr]">
        <section className="flex flex-col space-y-3 rounded-3xl border border-border bg-surface p-4">

          <label className="block space-y-1.5">
            <span className="mono-label text-muted-foreground">Classe</span>
            <select
              value={classId}
              onChange={(event) => {
                setClassId(event.target.value);
                setSelected([]);
              }}
              className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-primary"
            >
              <option value="">Toutes mes classes</option>
              {(classes.data ?? []).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name} · {row.school_year}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="mono-label text-muted-foreground">Élève</span>
            <select
              value={selected.length === 1 ? selected[0] : ""}
              onChange={(event) =>
                setSelected(event.target.value ? [event.target.value] : [])
              }
              className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-primary"
            >
              <option value="">Choisir un élève…</option>
              {filtered.map((student) => (
                <option key={student.id} value={student.id}>
                  {displayName(student)}
                </option>
              ))}
            </select>
          </label>

          <p className="mono-label text-muted-foreground">
            Ou sélectionne plusieurs élèves dans la liste ci-dessous.
          </p>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un élève ou une classe"
              className="w-full rounded-xl border border-border bg-background py-2.5 pl-9 pr-3 text-sm outline-none focus:border-primary"
            />
          </div>

          <div
            role="group"
            aria-label="Trier les élèves"
            className="flex gap-1 rounded-xl border border-border bg-background p-1"
          >
            {(
              [
                { value: "last", label: "Nom" },
                { value: "first", label: "Prénom" },
              ] as const
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setSortBy(option.value)}
                aria-pressed={sortBy === option.value}
                className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-bold uppercase transition-colors ${
                  sortBy === option.value
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Tri {option.label}
              </button>
            ))}
          </div>


          <div className="flex items-center justify-between">
            <p className="mono-label text-muted-foreground">
              {selected.length} sélectionné{selected.length > 1 ? "s" : ""}
            </p>
            {selected.length > 0 && (
              <button
                onClick={() => setSelected([])}
                className="mono-label text-muted-foreground hover:text-primary"
              >
                Tout désélectionner
              </button>
            )}
          </div>

          <div className="min-h-[240px] flex-1 space-y-1.5 overflow-y-auto pr-1">
            {students.isLoading && <p className="text-sm text-muted-foreground">Chargement…</p>}
            {!students.isLoading && filtered.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Aucun élève. Ajoute-les depuis « Gestion classes ».
              </p>
            )}
            {filtered.map((s) => {
              const active = selected.includes(s.id);
              return (
                <button
                  key={s.id}
                  onClick={() => toggle(s.id)}
                  className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    active
                      ? "border-primary bg-primary/10"
                      : "border-border bg-background hover:border-primary/40"
                  }`}
                >
                  <span
                    className={`grid size-6 shrink-0 place-items-center rounded-md border ${
                      active ? "border-primary bg-primary text-primary-foreground" : "border-border"
                    }`}
                  >
                    {active && <Check className="size-3.5" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">
                      {displayName(s)}
                    </span>
                    <span className="mono-label block text-muted-foreground">
                      {s.class_names.join(" · ") || "Sans classe"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <div className="space-y-6">
          <section className="space-y-4 rounded-3xl border border-border bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="size-4 text-primary" />
                <p className="text-sm font-bold uppercase">
                  {selected.length === 0
                    ? "Aucun élève sélectionné"
                    : selected.length === 1
                      ? `Élève : ${selectedNames[0]}`
                      : `${selected.length} élèves : ${selectedNames.slice(0, 3).join(", ")}${
                          selectedNames.length > 3 ? "…" : ""
                        }`}
                </p>
              </div>
              {activity && <ActivityIconBadge name={activity.name} />}
            </div>

            {activityList.length > 0 && (
              <div className="space-y-2">
                <p className="mono-label text-muted-foreground">Afficher une seule activité</p>
                <div className="flex flex-wrap gap-2">
                  {activityList.map((a) => {
                    const active = activity?.id === a.id;
                    return (
                      <button
                        key={a.id}
                        onClick={() => setActivityId(a.id)}
                        aria-pressed={active}
                        className={`flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors ${
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <ActivityIcon name={a.name} className="text-base" />
                        {a.name}
                        <span
                          className={
                            active ? "text-primary-foreground/80" : "text-muted-foreground/70"
                          }
                        >
                          {a.competencies.length}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {!activity && (
                  <p className="text-sm text-muted-foreground">
                    Sélectionne une activité pour afficher ses compétences.
                  </p>
                )}
              </div>
            )}

            {activityList.length === 0 && (
              <p className="text-sm text-muted-foreground">
                {classId ? (
                  <>
                    Aucune activité n'est programmée pour cette classe. Crée une séquence dans{" "}
                    <Link to="/prof/programme" className="text-primary underline">
                      Programme
                    </Link>{" "}
                    en lui associant une activité : elle deviendra alors évaluable ici.
                  </>
                ) : (
                  <>
                    Crée d'abord une activité et ses compétences cibles dans{" "}
                    <Link to="/prof/activites" className="text-primary underline">
                      Activités & compétences cibles
                    </Link>
                    .
                  </>
                )}
              </p>
            )}

            {isClimbing && activity && (
              <article className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/5 p-4">
                <div className="min-w-[200px] flex-1">
                  <p className="text-sm font-bold">🧗 Cotation max réussie</p>
                  <p className="text-xs text-muted-foreground">
                    Spécifique à l'escalade : la plus haute voie réussie par l'élève.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={soloId ? (climbingGrade.data ?? "") : ""}
                    onChange={(e) => void handleClimbingChange(e.target.value)}
                    className="min-w-[220px] rounded-xl border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary"
                  >
                    <option value="">Non renseigné</option>
                    {CLIMBING_GRADES.map((grade) => (
                      <option key={grade} value={grade}>
                        {grade}
                      </option>
                    ))}
                  </select>
                  {soloId && climbingGrade.data && (
                    <button
                      onClick={() => void handleClimbingChange("")}
                      aria-label="Retirer la cotation"
                      className="rounded-xl border border-border p-2 text-muted-foreground hover:text-primary"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>
              </article>
            )}



            {isBadminton && activity && (
              <article className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/5 p-4">
                <div className="min-w-[200px] flex-1">
                  <p className="text-sm font-bold">🏸 Poule de l'élève</p>
                  <p className="text-xs text-muted-foreground">
                    Spécifique au badminton : la poule dans laquelle joue l'élève.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={soloId ? (badmintonPool.data ?? "") : ""}
                    onChange={(e) => void handleBadmintonChange(e.target.value)}
                    className="min-w-[220px] rounded-xl border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary"
                  >
                    <option value="">Non renseignée</option>
                    {BADMINTON_POOLS.map((pool) => (
                      <option key={pool} value={pool}>
                        Poule {pool}
                      </option>
                    ))}
                  </select>
                  {soloId && badmintonPool.data && (
                    <button
                      onClick={() => void handleBadmintonChange("")}
                      aria-label="Retirer la poule"
                      className="rounded-xl border border-border p-2 text-muted-foreground hover:text-primary"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>
              </article>
            )}

            {isUltimate && activity && (
              <article className="space-y-4 rounded-2xl border border-primary/40 bg-primary/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-[200px] flex-1">
                    <p className="text-sm font-bold">🥏 Équipe de couleur</p>
                    <p className="text-xs text-muted-foreground">
                      Spécifique à l'ultimate : sélectionne des élèves puis choisis leur couleur
                      d'équipe. Les élèves d'une même couleur forment une équipe.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={soloId ? (ultimateTeamValue.data ?? "") : ""}
                      onChange={(e) => void handleUltimateChange(e.target.value)}
                      className="min-w-[220px] rounded-xl border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary"
                    >
                      <option value="">Sans équipe</option>
                      {ULTIMATE_TEAMS.map((team) => (
                        <option key={team.code} value={team.code}>
                          {team.emoji} Équipe {team.label}
                        </option>
                      ))}
                    </select>
                    {soloId && ultimateTeamValue.data && (
                      <button
                        onClick={() => void handleUltimateChange("")}
                        aria-label="Retirer l'équipe"
                        className="rounded-xl border border-border p-2 text-muted-foreground hover:text-primary"
                      >
                        <X className="size-4" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {ULTIMATE_TEAMS.map((team) => {
                    const members = filtered.filter((student) =>
                      (ultimateTeams.data ?? []).some(
                        (row) => row.student_id === student.id && row.team === team.code,
                      ),
                    );
                    if (members.length === 0) return null;
                    return (
                      <div
                        key={team.code}
                        className="rounded-xl border border-border bg-surface p-3"
                      >
                        <p className="text-sm font-bold">
                          {team.emoji} Équipe {team.label}{" "}
                          <span className="text-xs font-normal text-muted-foreground">
                            ({members.length})
                          </span>
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {members
                            .map((student) => `${student.first_name} ${student.last_name}`)
                            .join(", ")}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </article>
            )}

            {activity && activity.competencies.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Cette activité n'a pas encore de compétence cible.
              </p>
            )}

            <div className="space-y-5">
              {groupByAfl(activity?.competencies ?? [], (c) => c.afl).map((group) => (
                <div key={group.afl} className="space-y-3">
                  <div className="flex items-baseline gap-2">
                    <span className="rounded-lg bg-primary/15 px-2 py-1 font-mono text-xs font-bold uppercase text-primary">
                      {AFL_LABELS[group.afl]}
                    </span>
                    <span className="text-xs text-muted-foreground">{AFL_HINTS[group.afl]}</span>
                  </div>
                  {group.items.map((competency) => {
                    const currentLevelId = soloId
                      ? (markByCompetency.get(competency.id) ?? "")
                      : "";
                    return (
                      <article
                        key={competency.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background p-4"
                      >
                        <div className="min-w-[200px] flex-1">
                          <p className="text-sm font-bold">{competency.label}</p>
                          <p className="mono-label text-muted-foreground">
                            {competency.levels.length} niveaux
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {attribMode === "eleve" && soloId ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {competency.levels.map((level, index) => {
                                const active = currentLevelId === level.id;
                                return (
                                  <button
                                    key={level.id}
                                    onClick={() =>
                                      void handleChange(competency.id, active ? "" : level.id)
                                    }
                                    aria-pressed={active}
                                    aria-label={`${active ? "Retirer" : "Attribuer"} le niveau ${index + 1} (${level.label})`}
                                    className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition-colors ${
                                      active
                                        ? "border-primary bg-primary text-primary-foreground"
                                        : "border-border bg-surface text-muted-foreground hover:border-primary/40 hover:text-foreground"
                                    }`}
                                  >
                                    {active && <Check className="size-3" />}
                                    N{index + 1}
                                  </button>
                                );
                              })}
                              {currentLevelId && (
                                <span className="ml-1 text-xs text-muted-foreground">
                                  {competency.levels.find((l) => l.id === currentLevelId)?.label ??
                                    ""}
                                </span>
                              )}
                            </div>
                          ) : (
                            <>
                              <select
                                value={currentLevelId}
                                onChange={(e) => void handleChange(competency.id, e.target.value)}
                                disabled={competency.levels.length === 0}
                                className="min-w-[220px] rounded-xl border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary disabled:opacity-50"
                              >
                                <option value="">Non renseigné</option>
                                {competency.levels.map((level, index) => (
                                  <option key={level.id} value={level.id}>
                                    Niveau {index + 1} — {level.label}
                                  </option>
                                ))}
                              </select>
                              {soloId && currentLevelId && (
                                <button
                                  onClick={() => void handleChange(competency.id, "")}
                                  aria-label="Retirer le niveau attribué"
                                  className="rounded-xl border border-border p-2 text-muted-foreground hover:text-primary"
                                >
                                  <X className="size-4" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                        {isOrientation && competency.afl === "AFL2" && selected.length > 0 && (
                          <ObjectiveEditor
                            key={`${soloId ?? "group"}-${competency.id}`}
                            competencyId={competency.id}
                            studentIds={selected}
                            people={(students.data ?? [])
                              .filter((s) => selected.includes(s.id))
                              .map((s) => ({ id: s.id, name: `${s.first_name} ${s.last_name}` }))}
                            current={
                              soloId
                                ? ((objectives.data ?? []).find(
                                    (row) => row.competency_id === competency.id,
                                  ) ?? null)
                                : null
                            }
                          />
                        )}
                      </article>
                    );
                  })}
                </div>
              ))}
            </div>


            <p className="mono-label text-muted-foreground">
              « Non renseigné » n'attribue rien : la compétence n'apparaît pas dans le profil élève.
            </p>
          </section>

          <section className="space-y-4 rounded-3xl border border-border bg-surface p-5">
            <div>
              <h2 className="text-sm font-bold uppercase">Implication en EPS</h2>
              <p className="text-xs text-muted-foreground">
                Échelle positive de valorisation, sans note. « Non renseigné » n'affiche rien dans
                le profil élève.
              </p>
            </div>

            <div className="space-y-3">
              {ENGAGEMENT_INDICATORS.map((indicator) => {
                const current = soloId ? (engagementByCode.get(indicator.code) ?? "") : "";
                return (
                  <article
                    key={indicator.code}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background p-4"
                  >
                    <div className="min-w-[200px] flex-1">
                      <p className="text-sm font-bold">
                        <span aria-hidden>{indicator.emoji}</span> {indicator.label}
                      </p>
                      <p className="text-xs text-muted-foreground">{indicator.hint}</p>
                    </div>
                    <select
                      value={String(current)}
                      onChange={(e) => void handleEngagementChange(indicator.code, e.target.value)}
                      className="min-w-[220px] rounded-xl border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary"
                    >
                      <option value="">Non renseigné</option>
                      {ENGAGEMENT_LEVELS.map((level) => (
                        <option key={level.value} value={level.value}>
                          {level.label}
                        </option>
                      ))}
                    </select>
                  </article>
                );
              })}
            </div>
          </section>

          <section className="space-y-4 rounded-3xl border border-border bg-surface p-5">
            <div>
              <span className="mono-label rounded bg-surface-2 px-2 py-1 text-primary">
                Choix de l'élève
              </span>
              <h2 className="mt-2 text-sm font-bold uppercase">Points forts et objectif</h2>
              <p className="text-xs text-muted-foreground">
                Consultation uniquement : l'élève choisit lui-même ses 3 points forts et son point à
                travailler depuis son profil.
              </p>
            </div>

            {!soloId ? (
              <p className="text-sm text-muted-foreground">
                Sélectionne un seul élève pour voir ses choix.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2">
                  <p className="mono-label text-muted-foreground">
                    Points forts choisis par l'élève
                  </p>
                  {chosenStrengths.length > 0 ? (
                    <ul className="flex flex-wrap gap-2">
                      {chosenStrengths.map((item) => (
                        <li
                          key={item.code}
                          className="flex items-center gap-2 rounded-full border border-border bg-background px-3 py-2 text-sm font-medium"
                        >
                          <span aria-hidden>⭐</span>
                          {item.label}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      L'élève n'a pas encore choisi ses points forts.
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="mono-label text-muted-foreground">Objectif choisi par l'élève</p>
                  {chosenGoal ? (
                    <div className="flex items-center gap-3 rounded-2xl border border-border bg-background p-4">
                      <span className="text-2xl" aria-hidden>
                        🚀
                      </span>
                      <p className="text-base font-semibold">{chosenGoal.label}</p>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      L'élève n'a pas encore choisi son objectif.
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>

          {selected.length > 1 && (
            <p className="text-sm text-muted-foreground">
              En sélection multiple, le niveau choisi est appliqué à tous les élèves sélectionnés.
              Sélectionne un seul élève pour voir ses niveaux actuels.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Saisie d'un objectif quantifié x/y (course d'orientation, AFL2). */
function ObjectiveEditor({
  competencyId,
  studentIds,
  people,
  current,
}: {
  competencyId: string;
  studentIds: string[];
  people: { id: string; name: string }[];
  current: { achieved: number; target: number } | null;
}) {
  const queryClient = useQueryClient();
  const save = useServerFn(setStudentObjective);
  const clear = useServerFn(clearStudentObjective);
  const [achieved, setAchieved] = useState(current ? String(current.achieved) : "");
  const [target, setTarget] = useState(current ? String(current.target) : "");
  const [busy, setBusy] = useState(false);
  const [perPerson, setPerPerson] = useState(false);
  const [each, setEach] = useState<Record<string, string>>({});
  const a = Number(achieved);
  const t = Number(target);
  const multi = people.length > 1;
  const eachOk = people.every((p) => {
    const v = each[p.id] ?? "";
    return v === "" || (Number(v) >= 0 && Number(v) <= t && Number.isInteger(Number(v)));
  }) && people.some((p) => (each[p.id] ?? "") !== "");
  const valid = multi && perPerson
    ? target !== "" && t >= 1 && eachOk
    : achieved !== "" && target !== "" && t >= 1 && a >= 0 && a <= t;

  async function run(action: "save" | "clear") {
    setBusy(true);
    try {
      if (action === "save" && multi && perPerson) {
        const filled = people.filter((p) => (each[p.id] ?? "") !== "");
        for (const p of filled) {
          await save({ data: { studentIds: [p.id], competencyId, achieved: Number(each[p.id]), target: t } });
        }
        toast.success(`Balises enregistrées pour ${filled.length} élève${filled.length > 1 ? "s" : ""}`);
      } else if (action === "save") {
        await save({ data: { studentIds, competencyId, achieved: a, target: t } });
        toast.success(`Objectif ${a}/${t} enregistré`);
      } else {
        await clear({ data: { studentIds, competencyId } });
        setAchieved("");
        setTarget("");
        toast.success("Objectif retiré");
      }
      await queryClient.invalidateQueries({ queryKey: ["student-objectives"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Échec de l'enregistrement");
    } finally {
      setBusy(false);
    }
  }

  const input =
    "w-16 rounded-xl border border-border bg-surface px-2 py-2 text-center text-sm outline-none focus:border-primary";
  return (
    <div className="w-full space-y-2 border-t border-border pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold">🎯 Objectif quantifié</span>
        {multi && (
          <select
            value={perPerson ? "each" : "all"}
            onChange={(e) => setPerPerson(e.target.value === "each")}
            aria-label="Mode de saisie des balises"
            className="rounded-xl border border-border bg-surface px-2 py-2 text-xs outline-none focus:border-primary"
          >
            <option value="all">Même nombre pour tous</option>
            <option value="each">Nombre par élève</option>
          </select>
        )}
        {!(multi && perPerson) && (
        <input
          type="number"
          min={0}
          inputMode="numeric"
          value={achieved}
          onChange={(e) => setAchieved(e.target.value)}
          aria-label="Réalisé"
          placeholder="x"
          className={input}
        />
        )}
        <span className="text-sm font-bold">{multi && perPerson ? "Sur" : "/"}</span>
        <input
          type="number"
          min={1}
          inputMode="numeric"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          aria-label="Objectif"
          placeholder="y"
          className={input}
        />
        <button
          type="button"
          disabled={!valid || busy}
          onClick={() => void run("save")}
          className="rounded-xl bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-40"
        >
          Enregistrer
        </button>
        {current && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run("clear")}
            aria-label="Retirer l'objectif"
            className="rounded-xl border border-border p-2 text-muted-foreground hover:text-primary"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      {multi && perPerson && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {people.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-1.5">
              <span className="truncate text-sm">{p.name}</span>
              <span className="flex items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={t || undefined}
                  inputMode="numeric"
                  value={each[p.id] ?? ""}
                  onChange={(e) => setEach((cur) => ({ ...cur, [p.id]: e.target.value }))}
                  aria-label={`Balises trouvées — ${p.name}`}
                  placeholder="x"
                  className={input}
                />
                <span className="text-xs text-muted-foreground">/ {target || "y"}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {valid && !(multi && perPerson) && <ObjectiveBar achieved={a} target={t} />}
      {!valid && target !== "" && (perPerson ? people.some((p) => (each[p.id] ?? "") !== "") : achieved !== "") && (
        <p className="text-xs text-destructive">Le réalisé doit être entre 0 et l'objectif.</p>
      )}
    </div>
  );
}
