import DataState from "@/components/ui/DataState";
import PageHeading from "@/components/ui/PageHeading";
import useConfirmation from "@/hooks/useConfirmation";
import useAdminDraft, { clearAdminDraft } from "@/hooks/useAdminDraft";
import { useState, useEffect, useRef } from "react";
import { supabase, request } from "@/lib/supabase";
import { Card, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import Modal from "@/components/ui/Modal";
import { toast } from "sonner";
import {
  UserPlus,
  Copy,
  Trash2,
  Power,
  Link as LinkIcon,
  ClipboardList,
  CheckSquare,
  BookOpen,
  Target,
} from "lucide-react";

function JudgeModal({ isOpen, onClose, onSuccess }) {
  const [judgeName, setJudgeName] = useState("");
  const [loading, setLoading] = useState(false);
  useAdminDraft("new-judge", judgeName, setJudgeName, isOpen);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!judgeName.trim()) {
      toast.error("Please enter judge name");
      return;
    }

    setLoading(true);

    const { error } = await supabase.from("judges").insert({
      name: judgeName.trim(),
      active: true,
    });

    setLoading(false);

    if (error) {
      toast.error("Failed to add judge");
      return;
    }

    toast.success(`Judge ${judgeName} added successfully!`);
    clearAdminDraft("new-judge");
    setJudgeName("");
    onSuccess();
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Add New Judge" size="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <Label htmlFor="judgeName">
            Judge Name <span className="text-red-500">*</span>
          </Label>
          <Input
            id="judgeName"
            placeholder="Enter judge name"
            value={judgeName}
            onChange={(e) => setJudgeName(e.target.value)}
            autoFocus
            required
          />
        </div>

        <div className="flex gap-2 pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="flex-1"
          >
            Cancel
          </Button>
          <Button type="submit" disabled={loading} className="flex-1">
            {loading ? "Adding..." : "Add Judge"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function JudgeRoundsModal({
  isOpen,
  judge,
  rounds,
  selectedRoundIds,
  onSave,
  onClose,
}) {
  const [selection, setSelection] = useState([]);
  const [saving, setSaving] = useState(false);
  const initialized = useRef(null);

  useEffect(() => {
    if (!isOpen) {
      initialized.current = null;
      return;
    }
    if (initialized.current === judge?.id) return;
    initialized.current = judge?.id;
    setSelection([...(selectedRoundIds || [])]);
  }, [isOpen, judge?.id, selectedRoundIds]);

  const toggleRound = (roundId) => {
    setSelection((prev) => {
      const exists = prev.includes(roundId);
      if (exists) {
        return prev.filter((id) => id !== roundId);
      }
      return [...prev, roundId];
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(selection);
      onClose();
    } catch (error) {
      console.error("Failed to save judge assignments:", error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={judge ? `Assign Rounds to ${judge.name}` : "Assign Rounds"}
      size="md"
    >
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Choose which rounds this judge is responsible for. Judges only
          contribute scores to the rounds selected here.
        </p>

        <div className="space-y-2">
          {rounds.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No rounds available. Create rounds in the Competition Editor
              first.
            </p>
          ) : (
            rounds.map((round) => {
              const roundId = String(round.id);
              const checked = selection.includes(roundId);
              return (
                <label
                  key={roundId}
                  className="flex items-center justify-between gap-3 bg-secondary border border-border rounded-lg px-3 py-2 hover:border-blue-400 transition"
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      className="w-4 h-4"
                      checked={checked}
                      onChange={() => toggleRound(roundId)}
                    />
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        {round.name || `Round ${round.order_index}`}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Order #{round.order_index || "-"}
                      </p>
                    </div>
                  </div>
                  {checked && (
                    <CheckSquare size={18} className="text-primary" />
                  )}
                </label>
              );
            })
          )}
        </div>

        <div className="flex gap-2 pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="flex-1"
          >
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving} className="flex-1">
            {saving ? "Saving..." : "Save Assignments"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function JudgeCategoriesModal({
  isOpen,
  judge,
  categories,
  rounds,
  roundAssignments,
  onSave,
  onClose,
}) {
  const [selection, setSelection] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen && judge) {
      fetchCategoryAssignments();
    }
  }, [isOpen, judge]);

  const fetchCategoryAssignments = async () => {
    if (!judge) return;

    const { data, error } = await supabase
      .from("category_judges")
      .select("category_id")
      .eq("judge_id", judge.id);

    if (error) {
      console.error("Failed to fetch category assignments:", error);
      return;
    }

    const assigned = new Set((data || []).map((d) => String(d.category_id)));
    setSelection(
      categories.reduce((acc, cat) => {
        acc[String(cat.id)] = assigned.has(String(cat.id));
        return acc;
      }, {}),
    );
  };

  const toggleCategory = (categoryId) => {
    setSelection((prev) => ({
      ...prev,
      [categoryId]: !prev[categoryId],
    }));
  };

  const handleSave = async () => {
    if (!judge) return;
    setSaving(true);

    try {
      const toAssign = Object.keys(selection).filter(
        (catId) => selection[catId],
      );

      await supabase.assignJudges({
        judge_id: judge.id,
        kind: "category",
        ids: toAssign,
      });

      toast.success("Category assignments updated");
      await onSave();
      onClose();
    } catch (error) {
      console.error("Failed to save category assignments:", error);
      toast.error("Failed to update category assignments");
    } finally {
      setSaving(false);
    }
  };

  // Group categories by round
  const judgeRoundIds = new Set(
    roundAssignments[judge ? String(judge.id) : ""] || [],
  );
  const categoriesByRound = categories.reduce((acc, cat) => {
    if (judgeRoundIds.has(String(cat.round_id))) {
      const roundId = String(cat.round_id);
      if (!acc[roundId]) {
        acc[roundId] = [];
      }
      acc[roundId].push(cat);
    }
    return acc;
  }, {});

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        judge
          ? `Assign Scoring Categories to ${judge.name}`
          : "Assign Categories"
      }
      size="md"
    >
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Select which specific categories this judge will score within their
          assigned rounds.
        </p>

        {Object.keys(categoriesByRound).length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No rounds assigned to this judge. Assign rounds first.
          </p>
        ) : (
          <div className="space-y-4 max-h-96 overflow-y-auto">
            {rounds
              .filter((round) => categoriesByRound[String(round.id)])
              .map((round) => (
                <div
                  key={round.id}
                  className="border-l-4 border-primary/20 pl-4"
                >
                  <h4 className="font-semibold text-sm text-foreground mb-2">
                    {round.name || `Round ${round.order_index}`}
                  </h4>
                  <div className="space-y-2">
                    {(categoriesByRound[String(round.id)] || []).map(
                      (category) => (
                        <label
                          key={category.id}
                          className="flex items-center gap-3 bg-secondary border border-border rounded-lg px-3 py-2 hover:border-blue-400 transition"
                        >
                          <input
                            type="checkbox"
                            className="w-4 h-4"
                            checked={selection[String(category.id)] || false}
                            onChange={() => toggleCategory(String(category.id))}
                          />
                          <div className="flex-1">
                            <p className="text-sm font-medium text-foreground">
                              {category.name}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {category.percentage}% weight
                            </p>
                          </div>
                          {selection[String(category.id)] && (
                            <CheckSquare size={18} className="text-primary" />
                          )}
                        </label>
                      ),
                    )}
                  </div>
                </div>
              ))}
          </div>
        )}

        <div className="flex gap-2 pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="flex-1"
          >
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving} className="flex-1">
            {saving ? "Saving..." : "Save Categories"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export default function JudgesList() {
  const [lanOrigin, setLanOrigin] = useState(window.location.origin);
  useEffect(() => {
    request("/health")
      .then((health) => {
        if (health.lanOrigin) setLanOrigin(health.lanOrigin);
      })
      .catch(() => {});
  }, []);
  const [judges, setJudges] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const { confirmAction, confirmationDialog } = useConfirmation();
  const [rounds, setRounds] = useState([]);
  const [categories, setCategories] = useState([]);
  const [roundAssignments, setRoundAssignments] = useState({});
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAssignmentsModalOpen, setIsAssignmentsModalOpen] = useState(false);
  const [isCategoriesModalOpen, setIsCategoriesModalOpen] = useState(false);
  const [editingJudge, setEditingJudge] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    fetchData();

    // One invalidation refreshes the related judge/assignment snapshot once.
    const subscription = supabase
      .channel("judges-changes")
      .on("postgres_changes", { event: "*", schema: "public" }, () => {
        fetchData();
      })
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const fetchData = async () => {
    const [
      judgesRes,
      roundsRes,
      assignmentsRes,
      categoriesRes,
      categoryJudgesRes,
    ] = await Promise.all([
      supabase
        .from("judges")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase.from("rounds").select("*").order("order_index"),
      supabase.from("round_judges").select("round_id, judge_id"),
      supabase.from("categories").select("*").order("order_index"),
      supabase.from("category_judges").select("category_id, judge_id"),
    ]);

    const failure = [
      judgesRes,
      roundsRes,
      assignmentsRes,
      categoriesRes,
      categoryJudgesRes,
    ].find((result) => result.error);
    if (failure) {
      setLoadError(failure.error.message);
      setLoading(false);
      return;
    }
    setLoadError(null);
    const judgesData = judgesRes.data || [];
    const roundsData = roundsRes.data || [];
    const assignmentsData = assignmentsRes.data || [];
    const categoriesData = categoriesRes.data || [];

    const assignmentsMap = assignmentsData.reduce((acc, record) => {
      const judgeId = record.judge_id ? String(record.judge_id) : null;
      const roundId = record.round_id ? String(record.round_id) : null;
      if (!judgeId || !roundId) return acc;
      if (!acc[judgeId]) {
        acc[judgeId] = new Set();
      }
      acc[judgeId].add(roundId);
      return acc;
    }, {});

    const normalizedAssignments = Object.entries(assignmentsMap).reduce(
      (result, [judgeId, roundSet]) => {
        result[judgeId] = Array.from(roundSet);
        return result;
      },
      {},
    );

    setJudges(judgesData);
    setRounds(roundsData);
    setRoundAssignments(normalizedAssignments);
    setCategories(categoriesData);
    setLoading(false);
  };

  const copyJudgeLink = (token) => {
    const url = `${lanOrigin}/judge/${token}`;
    if (navigator.clipboard?.writeText)
      navigator.clipboard
        .writeText(url)
        .then(() => toast.success("Judge link copied"))
        .catch(() => {
          window.prompt("Copy this judge link:", url);
        });
    else window.prompt("Copy this judge link:", url);
  };

  const handleToggleActive = async (judge) => {
    const { error } = await supabase
      .from("judges")
      .update({ active: !judge.active })
      .eq("id", judge.id);

    if (error) {
      toast.error("Failed to update judge");
      return;
    }

    toast.success(`Judge ${judge.active ? "deactivated" : "activated"}`);
  };

  const handleDelete = async (judge) => {
    if (
      !(await confirmAction({
        title: `Delete ${judge.name}?`,
        description:
          "This permanently deletes the judge and all of their scores. Deactivate their access instead if scores should be retained.",
        label: "Delete judge",
      }))
    ) {
      return;
    }

    const { error } = await supabase.from("judges").delete().eq("id", judge.id);

    if (error) {
      toast.error("Failed to delete judge");
      return;
    }

    toast.success("Judge deleted successfully");
  };

  const openAssignmentsModal = (judge) => {
    setEditingJudge(judge);
    setIsAssignmentsModalOpen(true);
  };

  const openCategoriesModal = (judge) => {
    setEditingJudge(judge);
    setIsCategoriesModalOpen(true);
  };

  const handleSaveAssignments = async (selectedRoundIds) => {
    if (!editingJudge) return;

    try {
      await supabase.assignJudges({
        judge_id: editingJudge.id,
        kind: "round",
        ids: selectedRoundIds,
      });

      toast.success("Judge assignments updated");
      await fetchData();
    } catch (error) {
      console.error("Failed to update judge assignments:", error);
      toast.error(error.message || "Unable to update judge assignments");
      throw error;
    }
  };

  const handleSaveCategoryAssignments = async () => {
    await fetchData();
  };

  return (
    <div className="space-y-5">
      {confirmationDialog}
      <PageHeading
        title="The judging panel"
        description="Manage access, round assignments, and category responsibilities."
      />
      <Input
        aria-label="Search judges by name"
        placeholder="Find a judge by name"
        value={searchQuery}
        onChange={(event) => setSearchQuery(event.target.value)}
        className="max-w-md"
      />
      {/* Header Actions */}
      <div className="flex justify-between items-center">
        <div>
          <p className="text-sm text-muted-foreground">
            Total Judges:{" "}
            <span className="font-bold text-foreground">{judges.length}</span>
            {" • "}
            Active:{" "}
            <span className="font-bold text-accent">
              {judges.filter((j) => j.active).length}
            </span>
          </p>
        </div>
        <Button onClick={() => setIsModalOpen(true)} size="lg">
          <UserPlus className="mr-2" size={20} />
          Add Judge
        </Button>
      </div>

      {searchQuery &&
        !judges.some((judge) =>
          judge.name.toLowerCase().includes(searchQuery.toLowerCase()),
        ) && (
          <p className="text-sm text-muted-foreground py-6" role="status">
            No judges match this search.
          </p>
        )}
      {/* Judges List */}
      {loadError && judges.length > 0 && (
        <div className="inline-alert" role="alert">
          Judges could not refresh. Showing the last loaded panel.
          <Button variant="outline" onClick={fetchData}>
            Retry
          </Button>
        </div>
      )}
      {loadError && !judges.length ? (
        <DataState error={loadError} onRetry={fetchData} />
      ) : loading ? (
        <Card>
          <CardContent className="py-12 text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary/20 mx-auto"></div>
            <p className="mt-4 text-muted-foreground">Loading judges...</p>
          </CardContent>
        </Card>
      ) : judges.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <UserPlus
              size={48}
              className="mx-auto text-muted-foreground mb-4"
            />
            <p className="text-muted-foreground mb-4">No judges yet</p>
            <Button onClick={() => setIsModalOpen(true)} variant="outline">
              Add your first judge
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {judges
            .filter((judge) =>
              judge.name.toLowerCase().includes(searchQuery.toLowerCase()),
            )
            .map((judge) => (
              <Card
                key={judge.id}
                className={!judge.active ? "opacity-60" : ""}
              >
                <CardContent className="p-4">
                  <div className="flex items-start gap-4 flex-wrap">
                    {/* Avatar */}
                    <div
                      className={`w-12 h-12 rounded-full flex items-center justify-center text-primary-foreground font-bold text-lg flex-shrink-0 ${
                        judge.active ? " bg-primary" : "bg-gray-400"
                      }`}
                    >
                      {judge.name.charAt(0).toUpperCase()}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="text-lg font-bold text-foreground truncate">
                          {judge.name}
                        </h3>
                        {judge.active ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold bg-accent/10 text-accent">
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold bg-secondary text-foreground">
                            Inactive
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <LinkIcon size={14} />
                        <code className="text-xs bg-secondary px-2 py-1 rounded">
                          /judge/{judge.url_token.substring(0, 8)}...
                        </code>
                      </div>
                      <div className="mt-3 space-y-2">
                        <p className="text-xs font-semibold text-muted-foreground uppercase flex items-center gap-2">
                          <ClipboardList size={14} /> Assigned Rounds
                        </p>
                        {(() => {
                          const assignedIds =
                            roundAssignments[String(judge.id)] || [];
                          if (!assignedIds.length) {
                            return (
                              <p className="text-xs text-muted-foreground">
                                No rounds assigned
                              </p>
                            );
                          }
                          const badges = assignedIds
                            .map((roundId) =>
                              rounds.find(
                                (round) => String(round.id) === roundId,
                              ),
                            )
                            .filter(Boolean);
                          return (
                            <div className="flex flex-wrap gap-2">
                              {badges.map((round) => (
                                <span
                                  key={round.id}
                                  className="px-2 py-1 text-xs font-medium rounded-full bg-primary/10 text-primary border border-primary/20"
                                >
                                  {round.name || `Round ${round.order_index}`}
                                </span>
                              ))}
                            </div>
                          );
                        })()}
                      </div>

                      {/* Categories for assigned rounds */}
                      <div className="mt-3 space-y-2">
                        <p className="text-xs font-semibold text-muted-foreground uppercase flex items-center gap-2">
                          <BookOpen size={14} /> Scoring Categories
                        </p>
                        {(() => {
                          const assignedRoundIds =
                            roundAssignments[String(judge.id)] || [];
                          if (!assignedRoundIds.length) {
                            return (
                              <p className="text-xs text-muted-foreground">
                                No categories in assigned rounds
                              </p>
                            );
                          }
                          const judgeCategories = categories.filter((cat) =>
                            assignedRoundIds.includes(String(cat.round_id)),
                          );
                          if (!judgeCategories.length) {
                            return (
                              <p className="text-xs text-muted-foreground">
                                No categories in assigned rounds
                              </p>
                            );
                          }
                          return (
                            <div className="space-y-1">
                              {judgeCategories.map((cat) => (
                                <div
                                  key={cat.id}
                                  className="px-2 py-1.5 text-xs bg-primary/10 text-primary rounded border border-primary/20 flex items-center justify-between"
                                >
                                  <span className="font-medium">
                                    {cat.name}
                                  </span>
                                  <span className="text-xs bg-primary/10 px-1.5 py-0.5 rounded">
                                    {cat.percentage}%
                                  </span>
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2 flex-wrap w-full pt-3 border-t border-border">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => copyJudgeLink(judge.url_token)}
                      >
                        <Copy size={16} className="mr-1" />
                        Copy Link
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openAssignmentsModal(judge)}
                      >
                        <ClipboardList size={16} className="mr-1" />
                        Assign Rounds
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openCategoriesModal(judge)}
                      >
                        <Target size={16} className="mr-1" />
                        Assign Categories
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`${judge.active ? "Deactivate" : "Activate"} ${judge.name}`}
                        onClick={() => handleToggleActive(judge)}
                      >
                        <Power size={16} />
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        aria-label={`Delete ${judge.name}`}
                        onClick={() => handleDelete(judge)}
                      >
                        <Trash2 size={16} />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
        </div>
      )}

      {/* Add Judge Modal */}
      <JudgeModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={fetchData}
      />

      <JudgeRoundsModal
        isOpen={isAssignmentsModalOpen}
        judge={editingJudge}
        rounds={rounds}
        selectedRoundIds={
          editingJudge ? roundAssignments[String(editingJudge.id)] || [] : []
        }
        onSave={handleSaveAssignments}
        onClose={() => {
          setIsAssignmentsModalOpen(false);
          setEditingJudge(null);
        }}
      />

      <JudgeCategoriesModal
        isOpen={isCategoriesModalOpen}
        judge={editingJudge}
        categories={categories}
        rounds={rounds}
        roundAssignments={roundAssignments}
        onSave={handleSaveCategoryAssignments}
        onClose={() => {
          setIsCategoriesModalOpen(false);
          setEditingJudge(null);
        }}
      />
    </div>
  );
}
