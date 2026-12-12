#include <bits/stdc++.h>
using namespace std;

// Count characters with an ordered map, then remove the ones seen once.
int main() {
    string word;
    cin >> word;
    map<char, int> freq;
    for (char ch : word) freq[ch]++;
    for (auto it = freq.begin(); it != freq.end();) {
        if (it->second == 1) it = freq.erase(it);
        else ++it;
    }
    if (freq.count('a')) cout << "a appears " << freq['a'] << " times" << endl;
    cout << freq.size() << endl;
    return 0;
}
