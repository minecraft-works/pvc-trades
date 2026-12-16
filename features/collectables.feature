Feature: Collectables
  As a player who collects the server's own items
  I want one page with every server item the shops trade, drawn as in the game
  So that I can see what there is, and find its trades when I want one

  The server's items are the ones a player can't make: lore, a glint on an
  item that can't be enchanted, or levels above the game's. They are drawn as
  the plain game draws them, the textures read from Mojang's client jar a few
  bytes at a time (ADR-057). Players' game mods report the ones they see,
  with the item frames they hang in.

  Background:
    Given shops trade "Nerchius Poop", a "Revenge" helmet and the "Playtime Certificate", and plain diamonds

  @collectables
  Scenario: The page shows the server's items as the game draws them, and leads to their trades
    Given the game's textures can be read
    And the app is open
    When I open the Collectables page
    Then the collectables are "Revenge", "Playtime Certificate" and "Nerchius Poop"
    And they are grouped as "Armour & tools", "Tickets & certificates" and "Other"
    And "Nerchius Poop" is drawn as the game's brown dye, glinting, its name in the site's text
    And its lore is in the game's purple, with scrambled letters where the game scrambles them
    And "Revenge" is drawn with the game's texture, read from the jar in small ranges
    And "Revenge" lists its enchantment "Protection V" and nothing but its name, lore and "1 trade →"
    When I search the collectables for "pray lord"
    Then the collectables are "Nerchius Poop"
    When I show only the collectables of kind "Armour & tools"
    Then the page says no collectables match
    When I leave the Collectables page
    Then the trades show again and the address has no "#collectables"

  @collectables
  Scenario: A row's trades button lists the item's trades
    Given the game's textures can be read
    And the app is open at "#collectables"
    When I press "2 trades →" of "Playtime Certificate"
    Then the trades show again and the address has no "#collectables"
    And the give field should contain '"playtime certificate"'
    And the results list 2 trades

  @collectables
  Scenario: What players' game mods saw is listed too, with the item frames it hangs in
    Given the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I open the Collectables page
    Then the collectables of kind "Other" are "Nerchius Poop" and "Golden Poop"
    And "Golden Poop" says it was seen in the game, without a trades button
    When I press where "Nerchius Poop" hangs
    Then the map shows "Nerchius Poop" at "812, 70, -1204"

  @collectables
  Scenario: Without the textures every row shows its item's first letter
    Given the game's textures can't be had
    And the app is open
    When I open the Collectables page
    Then the collectables are "Revenge", "Playtime Certificate" and "Nerchius Poop"
    And every row shows its item's first letter

  @collectables
  Scenario: A jar that ignores the range is left at once for the copy of its textures
    Given the game's jar answers with the whole file
    And the app is open
    When I open the Collectables page
    Then "Revenge" is drawn with the game's texture

  @collectables @keyboard
  Scenario: The keyboard opens the page, searches it and leaves it
    Given the game's textures can be read
    And the app is open
    When I press Enter on the Collectables button
    Then the Collectables page takes the focus
    When I type "revenge" in the collectables search
    Then the collectables are "Revenge"
    When I press "Escape"
    Then the collectables are "Revenge", "Playtime Certificate" and "Nerchius Poop"
    When I press "Escape"
    Then the trades show again and the address has no "#collectables"
    And the Collectables button has the focus

  @collectables @touch
  Scenario: On a phone the rows fill the width and the controls are made for touch
    Given the game's textures can be read
    And the screen is a phone's, 390 pixels wide
    And the app is open at "#collectables"
    Then each row is as wide as the page
    And the page's buttons are at least 44 pixels tall
