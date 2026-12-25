// SPDX-License-Identifier: MPL-2.0
/**
 * The editor's menu items and checkboxes that a tour looks up by name, in Japanese and English.
 * Earlier names follow the current ones. Plus Editor checks the current ones against its packages.
 */
export const tourLabels = {
    views: {stage: ['実行画面', 'Run view', 'ステージ', 'Stage'], variables: ['変数一覧', 'Variable list', '変数', 'Variables']},
    places: {tab: ['タブで表示', 'Show in a tab'], drawer: ['引出しで表示', 'Show in the drawer'], none: ['表示しない', 'Do not show']},
    sides: {right: ['パネルを横に分割', 'Split right'], below: ['パネルを縦に分割', 'Split below']},
    /** `%1` is the name of the variable or list. */
    columns: {
        panel: ['「%1」を「変数一覧」に表示', 'Show %1 in the variable list', '「%1」を変数パネルに表示', 'Show %1 in the variable panel'],
        stage: ['「%1」を実行画面（ステージ）に表示', 'Show %1 in the Run view (Stage)']
    }
} as const;
