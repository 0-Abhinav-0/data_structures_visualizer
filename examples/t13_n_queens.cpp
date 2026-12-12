#include <bits/stdc++.h>
using namespace std;

int n, solutions = 0;
vector<int> queens;  // queens[row] = column of the queen in that row, -1 = empty

bool safe(int row, int col) {
    for (int r = 0; r < row; r++) {
        int c = queens[r];
        if (c == col || abs(c - col) == row - r) return false;
    }
    return true;
}

void solve(int row) {
    if (row == n) {
        solutions++;
        return;
    }
    for (int col = 0; col < n; col++) {
        if (!safe(row, col)) continue;
        queens[row] = col;  // place a queen
        solve(row + 1);
        queens[row] = -1;   // undo it (backtrack)
    }
}

int main() {
    cin >> n;
    queens.assign(n, -1);
    solve(0);
    cout << solutions << endl;
    return 0;
}
