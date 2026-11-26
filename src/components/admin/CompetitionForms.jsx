import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import Modal from "@/components/ui/Modal";
import { Save, X, Plus } from "lucide-react";

export function CategoryForm({
  isAddModalOpen,
  setIsAddModalOpen,
  editingCategory,
  categoryForm,
  setCategoryForm,
  roundsLoading,
  rounds,
  getTotalPercentage,
  getTotalPoints,
  handleRemoveCriterion,
  newCriterion,
  setNewCriterion,
  handleAddCriterion,
  handleSaveCategory,
  loading,
}) {
  return (
    <Modal
      isOpen={isAddModalOpen}
      onClose={() => setIsAddModalOpen(false)}
      title={editingCategory ? "Edit Category" : "New Category"}
      size="lg"
    >
      <div className="space-y-6">
        {/* Category Basic Info */}
        <div className="space-y-4">
          <div>
            <Label>Category Name</Label>
            <Input
              aria-label="Category name"
              placeholder="e.g., Opening Statement, Swimwear, Q&A"
              value={categoryForm.name}
              onChange={(e) =>
                setCategoryForm({ ...categoryForm, name: e.target.value })
              }
            />
          </div>

          <div>
            <Label>Category Description (Optional)</Label>
            <textarea
              aria-label="Category description"
              className="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              rows={3}
              placeholder="Brief description of this category..."
              value={categoryForm.description}
              onChange={(e) =>
                setCategoryForm({
                  ...categoryForm,
                  description: e.target.value,
                })
              }
            />
          </div>

          <div>
            <Label>Round</Label>
            <select
              aria-label="Round"
              value={categoryForm.round_id || ""}
              onChange={(e) =>
                setCategoryForm({ ...categoryForm, round_id: e.target.value })
              }
              className="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              disabled={roundsLoading || rounds.length === 0}
            >
              {roundsLoading && <option>Loading rounds...</option>}
              {!roundsLoading &&
                rounds.map((round) => (
                  <option key={round.id} value={round.id}>
                    {round.name || `Round ${round.order_index}`}
                  </option>
                ))}
            </select>
            <p className="text-xs text-muted-foreground mt-1">
              Assign this category to its competition round.
            </p>
          </div>

          <div>
            <Label>Category Percentage</Label>
            <div className="flex items-center gap-2">
              <Input
                aria-label="Category percentage"
                type="number"
                min="0"
                max="100"
                step="0.1"
                placeholder="e.g., 25"
                value={categoryForm.percentage}
                onChange={(e) =>
                  setCategoryForm({
                    ...categoryForm,
                    percentage: e.target.value,
                  })
                }
              />
              <span className="text-lg font-bold text-primary">%</span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Round allocation total:{" "}
              {getTotalPercentage(categoryForm.round_id)}% / 100%
            </p>
          </div>

          <div>
            <Label>Judge Allocation for This Category (Optional)</Label>
            <Input
              aria-label="Category judge allocation"
              type="number"
              min="0"
              placeholder="Leave blank to use round-level allocation"
              value={categoryForm.judge_allocation}
              onChange={(e) =>
                setCategoryForm({
                  ...categoryForm,
                  judge_allocation: e.target.value,
                })
              }
            />
            <p className="text-xs text-muted-foreground mt-1">
              Override the round-level judge count for this specific category.
              Useful when some judges only score certain categories.
            </p>
          </div>
        </div>

        {/* Criteria Section */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <Label>Criteria for Judging</Label>
            <p className="text-sm text-muted-foreground">
              Total:{" "}
              <span
                className={`font-bold ${getTotalPoints() === 100 ? "text-accent" : "text-primary"}`}
              >
                {getTotalPoints()}/100 pts
              </span>
            </p>
          </div>

          {/* Criteria List */}
          {categoryForm.criteria.length > 0 && (
            <div className="space-y-2">
              {categoryForm.criteria.map((criterion, index) => (
                <div
                  key={index}
                  className="flex items-center gap-2 bg-secondary/50 p-3 rounded"
                >
                  <div className="flex-1">
                    <p className="text-sm font-medium text-foreground">
                      {criterion.name}
                    </p>
                  </div>
                  <div className="text-sm font-bold text-primary">
                    {criterion.max_points} pts
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Remove ${criterion.name}`}
                    onClick={() => handleRemoveCriterion(index)}
                  >
                    <X size={16} />
                  </Button>
                </div>
              ))}
            </div>
          )}

          {/* Add New Criterion */}
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Label className="text-xs">Criteria Name</Label>
              <Input
                aria-label="Criterion name"
                placeholder="e.g., Stage Presence"
                value={newCriterion.name}
                onChange={(e) =>
                  setNewCriterion({ ...newCriterion, name: e.target.value })
                }
                onKeyPress={(e) => e.key === "Enter" && handleAddCriterion()}
              />
            </div>
            <div className="w-32">
              <Label className="text-xs">Max Points</Label>
              <div className="flex items-center gap-1">
                <Input
                  aria-label="Criterion maximum points"
                  type="number"
                  min="0"
                  max="100"
                  placeholder="50"
                  value={newCriterion.max_points}
                  onChange={(e) =>
                    setNewCriterion({
                      ...newCriterion,
                      max_points: e.target.value,
                    })
                  }
                  onKeyPress={(e) => e.key === "Enter" && handleAddCriterion()}
                />
                <span className="text-xs text-muted-foreground">pts</span>
              </div>
            </div>
            <Button onClick={handleAddCriterion} variant="outline">
              <Plus size={16} className="mr-2" />
              Add
            </Button>
          </div>
        </div>

        {/* Save Button */}
        <div className="flex gap-2">
          <Button
            onClick={handleSaveCategory}
            className="flex-1"
            disabled={loading}
          >
            <Save size={16} className="mr-2" />
            {loading ? "Saving..." : "Save Changes"}
          </Button>
          <Button variant="outline" onClick={() => setIsAddModalOpen(false)}>
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function RoundForm({
  isRoundModalOpen,
  setIsRoundModalOpen,
  resetRoundForm,
  roundForm,
  handleRoundInputChange,
  activeJudgeCount,
  handleSaveRoundSettings,
}) {
  return (
    <Modal
      isOpen={isRoundModalOpen}
      onClose={() => {
        setIsRoundModalOpen(false);
        resetRoundForm();
      }}
      title={roundForm.id ? "Edit Round" : "Add Round"}
      size="md"
    >
      <div className="space-y-6">
        <div className="space-y-4">
          <div>
            <Label>Round Name</Label>
            <Input
              aria-label="Round name"
              placeholder="e.g., Preliminary Showcase"
              value={roundForm.name}
              onChange={(e) => handleRoundInputChange("name", e.target.value)}
            />
          </div>

          <div>
            <Label>Judge Allocation (optional)</Label>
            <div className="flex items-center gap-2">
              <Input
                aria-label="Expected judges"
                type="number"
                min="0"
                placeholder="e.g., 10"
                value={roundForm.judge_target}
                onChange={(e) =>
                  handleRoundInputChange("judge_target", e.target.value)
                }
              />
              <span className="text-sm text-muted-foreground">judges</span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Leave blank to use all active judges for this round (currently{" "}
              {activeJudgeCount}).
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <Label>Max Participants</Label>
              <Input
                aria-label="Maximum participants per division"
                type="number"
                min="0"
                placeholder="e.g., 12"
                value={roundForm.max_per_gender}
                onChange={(e) =>
                  handleRoundInputChange("max_per_gender", e.target.value)
                }
              />
            </div>
            <div>
              <Label>Advance per Gender</Label>
              <Input
                aria-label="Advancement per division"
                type="number"
                min="0"
                placeholder="e.g., 6"
                value={roundForm.advance_per_gender}
                onChange={(e) =>
                  handleRoundInputChange("advance_per_gender", e.target.value)
                }
              />
            </div>
            <div>
              <Label>Highlight per Gender</Label>
              <Input
                aria-label="Highlights per division"
                type="number"
                min="0"
                placeholder="e.g., 3"
                value={roundForm.highlight_per_gender}
                onChange={(e) =>
                  handleRoundInputChange("highlight_per_gender", e.target.value)
                }
              />
            </div>
          </div>
        </div>

        <div className="flex gap-2">
          <Button onClick={handleSaveRoundSettings} className="flex-1">
            <Save size={16} className="mr-2" />
            Save Round
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setIsRoundModalOpen(false);
              resetRoundForm();
            }}
          >
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  );
}
