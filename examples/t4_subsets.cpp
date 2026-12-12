#include <bits/stdc++.h>
using namespace std;

vector<vector<int>> res;

void dfs(vector<int>& nums, int i, vector<int>& path) {
    if (i == (int)nums.size()) {
        res.push_back(path);
        return;
    }
    path.push_back(nums[i]);
    dfs(nums, i + 1, path);
    path.pop_back();
    dfs(nums, i + 1, path);
}

int main() {
    vector<int> nums = {1, 2, 3};
    vector<int> path;
    dfs(nums, 0, path);
    for (auto& s : res) {
        cout << "[";
        for (int x : s) cout << x << " ";
        cout << "]\n";
    }
    return 0;
}
