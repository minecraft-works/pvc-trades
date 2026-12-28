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
    And they are grouped as "Armor & Wings", "Playtime & AFK", "Rarities" and "Other"
    # Rare by nature, known before anyone trades or sees one
    And "Dragon egg" says it was not seen yet, without a trades button or a place
    And "Nerchius Poop" is drawn as the game's brown dye, glinting, its name in the site's text
    And its lore is in the game's purple, with scrambled letters where the game scrambles them
    And "Revenge" is drawn with the game's texture, read from the jar in small ranges
    And "Revenge" lists its enchantment "Protection V" and nothing but its name, lore and 1 trade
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
  Scenario: The search's category filters the collectables like the trades, whatever the groups they are listed in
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
    And "Golden Poop" has no trades button or seen label
    And "Golden Poop" has no place to show on the map
    And the place button of "Nerchius Poop" counts 1 place
    When I press where "Nerchius Poop" was seen
    Then the map shows "Nerchius Poop" at "812, 70, -1204"
    And the map draws "Nerchius Poop" as the game draws it
    # From the item, the map leads back to it
    When I click the placed "Nerchius Poop" on the map
    Then the map dialog should be closed
    And the focus is on where "Nerchius Poop" was seen

  @collectables
  Scenario: Placed lists what players saw in item frames
    Given the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I open the Collectables view
    And I show only the collectables placed in the world
    Then the collectables are "Nerchius Poop"
    When I show every collectable
    Then the collectables of kind "Other" are "Golden Poop" and "Nerchius Poop"

  @collectables @map @error
  Scenario: Without the game's textures a placed item shows on the map by its first letter
    Given the game's textures can't be had
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I choose the "Map" tab
    And I show the "Collectables" layer on the map as "Placed"
    And I show all on the map
    Then the map draws "Nerchius Poop" by its first letter

  @collectables @keyboard
  Scenario: The keyboard chooses Placed
    Given the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I open the Collectables view
    And I press "ArrowLeft" on the view's filter
    Then the collectables are "Nerchius Poop"
    And the view's filter has the focus on "Placed"

  @collectables @touch
  Scenario: On a phone the filter is short, and a tap chooses Placed
    Given the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the screen is a phone's, 390 pixels wide
    And the app is open
    When I tap the "Collectables" tab
    Then the gallery's filter reads "Shops", "Placed" and "All"
    When I tap Placed on the collectables' filter
    Then the collectables are "Nerchius Poop"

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
  Scenario: Placeholder tiles stand where the collectables will be while they load
    Given the game's textures can be read, but their list is slow to arrive
    And the app is open
    When I open the Collectables view
    Then the view shows placeholder tiles while it loads
    When the list of the game's textures arrives
    Then the collectables are "Revenge", "Playtime Certificate", "Dragon egg" and "Nerchius Poop"
  @collectables
  Scenario: New shop data keeps the items drawn where they are; another filter shows its items from the top
    Given the game's textures can be read
    And the app is open
    When I open the Collectables view
    And I scroll the Collectables view to its foot in a short window
    And I mark what the Collectables view shows
    And the shop data refreshes with one trade of "Playtime Certificate" gone
    Then "Playtime Certificate" offers 1 trade
    And the Collectables view kept what it showed, drawn, at the same place
    When I show only the collectables in the shops of the search
    Then the Collectables view shows from its top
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

  @collectables @error
  Scenario: Pictures that couldn't be had at first are drawn when the view shows again
    Given the game's textures can be read
    And the list of the game's textures can't be had until the connection is back
    And the app is open
    When I open the Collectables view
    Then every row shows its item's first letter
    When the connection is back
    And I choose the "Trades" tab
    And I choose the "Collectables" tab
    Then "Revenge" is drawn with the game's texture, read from the jar in small ranges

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

  @collectables
  Scenario: Vote potions with custom effects show in the Vote Potions group and are searchable by effect
    Given the game's textures can be read
    And players' game mods saw a vote potion "Dose of Rotten Cats" with custom effects
    And the app is open
    When I open the Collectables view
    Then the collectables of kind "Vote Potions" are "Dose of Rotten Cats"
    And "Dose of Rotten Cats" lists its effects "Instant Damage III (00:11)" and "Jump Boost 253 (00:04)"
    When I search the Buying field for "jump boost"
    Then the collectables are "Dose of Rotten Cats"

  @collectables
  Scenario: Collectables can be sorted by Type or Last added, and the choice is kept
    Given the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I open the Collectables view
    Then the collectables are "Revenge", "Playtime Certificate", "Dragon egg", "Golden Poop" and "Nerchius Poop"
    When I sort the collectables by "Last added"
    Then the collectables are "Golden Poop", "Nerchius Poop", "Dragon egg", "Playtime Certificate" and "Revenge" without group dividers
    When I reload the page
    Then the collectables are "Golden Poop", "Nerchius Poop", "Dragon egg", "Playtime Certificate" and "Revenge" without group dividers
    When I sort the collectables by "Type"
    Then the collectables are "Revenge", "Playtime Certificate", "Dragon egg", "Golden Poop" and "Nerchius Poop"

  @collectables @keyboard
  Scenario: Arrow keys switch the collectables sort order
    Given the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open at "#collectables"
    When I press "ArrowRight" on the collectables sort
    Then the collectables are "Golden Poop", "Nerchius Poop", "Dragon egg", "Playtime Certificate" and "Revenge" without group dividers
    When I press "ArrowLeft" on the collectables sort
    Then the collectables are "Revenge", "Playtime Certificate", "Dragon egg", "Golden Poop" and "Nerchius Poop"

  @collectables @touch
  Scenario: On a phone, collectables can be sorted by Added and Type with taps
    Given the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the screen is a phone's, 390 pixels wide
    And the app is open at "#collectables"
    When I tap the "Added" collectables sort
    Then the collectables are "Golden Poop", "Nerchius Poop", "Dragon egg", "Playtime Certificate" and "Revenge" without group dividers
    When I tap the "Type" collectables sort
    Then the collectables are "Revenge", "Playtime Certificate", "Dragon egg", "Golden Poop" and "Nerchius Poop"