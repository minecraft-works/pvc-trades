Feature: Collectables
  As a player who collects the server's own items
  I want a view with every server item the shops trade, drawn as in the game
  So that I can see what there is, and find its trades when I want one

  The server's items are the ones a player can't make: lore, a glint on an
  item that can't be enchanted, or levels above the game's. They are drawn as
  the plain game draws them, the textures read from Mojang's client jar a few
  bytes at a time (ADR-057). Players' game mods report the ones they see,
  with the item frames they hang in. The view is a tab under the search: the
  Buying field also finds them by their name and lore (ADR-058).

  Background:
    Given shops trade "Nerchius Poop", a "Revenge" helmet and the "Playtime Certificate", and plain diamonds

  @collectables
  Scenario: The view shows the server's items as the game draws them, and follows the search
    Given the game's textures can be read
    And the app is open
    When I open the Collectables view
    Then the collectables are "Revenge", "Playtime Certificate", "Dragon egg" and "Nerchius Poop"
    And they are grouped as "Gear", "Admin Currency", "Collectables & Rarities" and "Other"
    # Rare by nature, known before anyone trades or sees one
    And "Dragon egg" says it was not seen yet, without a trades button or a place
    And "Nerchius Poop" is drawn as the game's brown dye, glinting, its name in the site's text
    And its lore is in the game's purple, with scrambled letters where the game scrambles them
    And "Revenge" is drawn with the game's texture, read from the jar in small ranges
    And "Revenge" lists its enchantment "Protection V" and nothing but its name, lore and "1 trade →"
    When I search the Buying field for "pray lord"
    Then the collectables are "Nerchius Poop"
    And the "Collectables" tab counts 1
    When I show only the collectables in the shops of the search
    Then the view says no collectables match the search
    When I choose the "Trades" tab
    Then the trades show again and the address has no "#collectables"

  @collectables
  Scenario: A row's trades button lists the item's trades, and Back returns to the view as it was left
    Given the game's textures can be read
    And the app is open at "?pay=certificate#collectables"
    And I scroll the Collectables view to its foot in a short window
    When I press "2 trades →" of "Playtime Certificate"
    Then the trades show again and the address has no "#collectables"
    And the give field should contain '"playtime certificate"'
    And the results list 2 trades
    And I watch the Collectables view for changes
    When I go back in the browser
    Then the Collectables view is as I left it: the same place, nothing drawn again, the focus on "2 trades of Playtime Certificate"
    And the collectables are "Playtime Certificate"
    And the give field should contain "certificate"
    When I go forward in the browser
    Then the trades show again and the address has no "#collectables"
    And the give field should contain '"playtime certificate"'

  @collectables
  Scenario: The search's category filters the collectables like the trades, which are grouped by the same categories
    Given the game's textures can be read
    And the app is open at "?lens=gear#collectables"
    Then the collectables are "Revenge"
    And the "Collectables" tab counts 1
    When I remove the "Gear" pill
    Then the collectables are "Revenge", "Playtime Certificate", "Dragon egg" and "Nerchius Poop"
    And the category titles stick under the search and the bar while they show, at the window's top while they're away

  @collectables @error
  Scenario: A part of the search only shops can answer leaves the collectables to the shops, and says why
    Given the game's textures can be read
    And the app is open at "?near=spawn-1000#collectables"
    Then the filter can't show unsold collectables, because "Only shops can answer Nearby"

  @collectables
  Scenario: What players' game mods saw is listed too, with the item frames it hangs in
    Given the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I open the Collectables view
    Then the collectables of kind "Other" are "Golden Poop" and "Nerchius Poop"
    And "Golden Poop" says it was seen in the game, without a trades button
    And "Golden Poop" has no place to show on the map
    And the place button of "Nerchius Poop" counts 1 place
    When I press where "Nerchius Poop" was seen
    Then the map shows "Nerchius Poop" at "812, 70, -1204"
    And the map draws "Nerchius Poop" as the game draws it
    # From the item, the map leads back to it
    When I click the placed "Nerchius Poop" on the map
    Then the map dialog should be closed
    And the focus is on where "Nerchius Poop" was seen

  @collectables @map
  Scenario: Placed lists what players saw in item frames, and the Map tab shows each where it is, as the game draws it
    Given the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I open the Collectables view
    And I show only the collectables placed in the world
    Then the collectables are "Nerchius Poop"
    When I choose the "Map" tab
    Then the Map view counts 1 placed
    And the map draws "Nerchius Poop" as the game draws it
    When I click the placed "Nerchius Poop" on the map
    Then the Collectables view shows "Nerchius Poop" in front of me, its place button focused
    When I go back in the browser
    Then the Map view counts 1 placed
    When I choose the "Collectables" tab
    And I show every collectable
    And I choose the "Map" tab
    Then the Map view shows nothing placed

  @collectables @map @error
  Scenario: Without the game's textures a placed item shows on the map by its first letter
    Given the game's textures can't be had
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I open the Collectables view
    And I show only the collectables placed in the world
    And I choose the "Map" tab
    Then the map draws "Nerchius Poop" by its first letter

  @collectables @map @keyboard
  Scenario: The keyboard chooses Placed, and the Map tab shows what was placed
    Given the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I open the Collectables view
    And I press "ArrowLeft" on the view's filter
    Then the collectables are "Nerchius Poop"
    When I press "ArrowRight" on the "Collectables" tab
    Then the Map view counts 1 placed

  @collectables @map @touch
  Scenario: On a phone the filter is short, and a tap on what was placed on the map shows it in the view
    Given the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the screen is a phone's, 390 pixels wide
    And the app is open
    When I tap the "Collectables" tab
    Then the gallery's filter reads "Shops", "Placed" and "All"
    When I tap Placed on the collectables' filter
    And I tap the "Map" tab
    And I tap the placed "Nerchius Poop" on the map
    Then the Collectables view shows "Nerchius Poop" in front of me, its place button focused

  @collectables @back
  Scenario: An item seen at several places shows them all on one map, and Back closes it
    Given the game's textures can be read
    And players' game mods saw a "Dragon egg" placed at 3 places, 2 in the Overworld and 1 in the End
    And the app is open
    When I open the Collectables view
    Then the place button of "Dragon egg" counts 3 places
    When I press where "Dragon egg" was seen
    Then the map is titled "Dragon egg: 3 places" and says "Overworld: 2 places"
    And the map draws "Dragon egg" at 2 places
    And the results map offers the "The End"
    And the map has no legend of deals: places have none
    When I go back in the browser
    Then the map dialog should be closed
    And the Collectables view shows

  @collectables @keyboard
  Scenario: The keyboard opens everywhere an item was seen
    Given the game's textures can be read
    And players' game mods saw a "Dragon egg" placed at 3 places, 2 in the Overworld and 1 in the End
    And the app is open at "#collectables"
    When I press Enter on where "Dragon egg" was seen
    Then the map is titled "Dragon egg: 3 places" and says "Overworld: 2 places"
    When I press "Escape"
    Then the map dialog should be closed
    And the focus is on where "Dragon egg" was seen

  @collectables @touch
  Scenario: On a phone the place button is made for a finger
    Given the game's textures can be read
    And players' game mods saw a "Dragon egg" placed at 3 places, 2 in the Overworld and 1 in the End
    And the screen is a phone's, 390 pixels wide
    And the app is open at "#collectables"
    Then the page's buttons are at least 44 pixels tall
    When I tap where "Dragon egg" was seen
    Then the map is titled "Dragon egg: 3 places" and says "Overworld: 2 places"

  @collectables
  Scenario: Without the textures every row shows its item's first letter
    Given the game's textures can't be had
    And the app is open
    When I open the Collectables view
    Then the collectables are "Revenge", "Playtime Certificate", "Dragon egg" and "Nerchius Poop"
    And every row shows its item's first letter

  @collectables
  Scenario: A jar that ignores the range is left at once for the copy of its textures
    Given the game's jar answers with the whole file
    And the app is open
    When I open the Collectables view
    Then "Revenge" is drawn with the game's texture

  @collectables @keyboard
  Scenario: The keyboard reaches the view through the tabs, searches it and leaves it
    Given the game's textures can be read
    And the app is open
    When I press "ArrowRight" on the "Trades" tab
    Then the Collectables view shows and the "Collectables" tab has the focus
    When I type "revenge" in the Buying field
    Then the collectables are "Revenge"
    When I clear the Buying field with Escape
    Then the collectables are "Revenge", "Playtime Certificate", "Dragon egg" and "Nerchius Poop"
    When I press "Home" on the "Collectables" tab
    Then the trades show again and the address has no "#collectables"
    And the "Trades" tab has the focus

  @collectables @touch
  Scenario: On a phone the tiles stand two across and the controls are made for touch
    Given the game's textures can be read
    And the screen is a phone's, 390 pixels wide
    And the app is open at "#collectables"
    Then the tiles stand two across the page
    And the category titles stick under the search and the bar while they show, at the window's top while they're away
    And the page's buttons are at least 44 pixels tall

  @collectables @back
  Scenario: Back and Forward, again and again, between an item's trades and the view keep the view's place
    Given the game's textures can be read
    And the app is open at "#collectables"
    When I scroll the page halfway down in a short window
    And I show the trades of "Playtime Certificate" from its row, where the page is
    And I go back in the browser
    Then the page is back where I left it
    When I go forward in the browser
    And I go back in the browser
    Then the page is back where I left it
    When I go forward in the browser
    And I go back in the browser
    Then the page is back where I left it